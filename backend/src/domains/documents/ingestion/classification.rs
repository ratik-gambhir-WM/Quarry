use crate::{
    adapters::openai::client::{DecisionAnswer, DecisionChoice, DecisionQuestion, OpenAiClient},
    domains::documents::model::{DocumentChunk, DocumentClassification},
    shared::prompts::PromptId,
};
use tokio::sync::Semaphore;

const MAX_TEXT_BYTES: usize = 512 * 1024;

struct Category {
    id: &'static str,
    label: &'static str,
    boundary: &'static str,
}

// revisit this later

const CATEGORIES: &[Category] = &[
    Category { id: "product_architecture", label: "Product Architecture", boundary: "Product design and composition: components, runtime/deployment patterns, technical dependencies, interfaces and system context. Employee IT is corporate IT; hosting capacity is product infrastructure." },
    Category { id: "product_infrastructure", label: "Product Infrastructure", boundary: "Product hosting/runtime environments, capacity, performance, availability, resilience and scalability. Excludes internal corporate infrastructure and enterprise continuity planning." },
    Category { id: "product_security", label: "Product Security", boundary: "Security of product code and customer-facing services: application design, vulnerabilities, secure coding, threat modeling and product security testing. Excludes company-wide security programs and corporate controls." },
    Category { id: "sdlc", label: "Software Development Lifecycle (SDLC)", boundary: "Software planning, build, test, release and change: engineering workflows, CI/CD, QA, release controls and change management. Excludes architecture and technology obsolescence." },
    Category { id: "product_portfolio_roadmap", label: "Product Portfolio & Roadmap", boundary: "Offered/planned products and capabilities, roadmap, lifecycle, prioritization and portfolio decisions. Technical modernization belongs elsewhere when it is the main subject." },
    Category { id: "technical_debt_modernization", label: "Technical Debt & Modernization", boundary: "Obsolete/fragile product technologies, maintainability constraints, accumulated debt, and modernization/remediation plans or effort." },
    Category { id: "corporate_it_infrastructure", label: "Corporate IT & Enterprise Systems", boundary: "Internal employee technology and business systems: endpoints, corporate networks, identity/access platforms, collaboration and enterprise applications. Excludes security-program governance and product infrastructure." },
    Category { id: "cybersecurity", label: "Cybersecurity Program & Operations", boundary: "Enterprise security organization, policies, architecture/controls, SOC, threat/vulnerability management, incident response and corporate security operations. Product application security belongs in Product Security." },
    Category { id: "it_operations", label: "IT Operations & Service Management", boundary: "Internal technology delivery/support: service desk, ITSM, endpoint support, systems administration and operational performance. Excludes product service operations." },
    Category { id: "business_continuity_disaster_recovery", label: "Business Continuity & Disaster Recovery", boundary: "Enterprise continuity/recovery planning, business impact, recovery objectives, crisis plans and exercises. Product-specific resilience belongs in Product Infrastructure." },
    Category { id: "compliance_privacy", label: "Compliance, Privacy & Control Obligations", boundary: "Regulatory/contractual controls, audit evidence, privacy, data protection requirements and compliance monitoring. Security operations belong here only when compliance evidence is the focus." },
    Category { id: "technology_vendors_licensing", label: "Technology Vendors & Licensing", boundary: "Technology providers, vendor arrangements, software/cloud license inventories, entitlements, renewals and obligations. Vendor security assessments go to Cybersecurity; ownership/infringement matters go to Legal & Intellectual Property." },
    Category { id: "data_architecture_infrastructure", label: "Data Architecture & Platforms", boundary: "Data topology/design: warehouses, lakes, storage, models, components and hosting architecture. Excludes pipeline implementation and movement." },
    Category { id: "data_engineering_integration", label: "Data Engineering & Integration", boundary: "Ingestion, ETL/ELT, transformations, orchestration, pipelines, APIs and data movement/exchange between systems." },
    Category { id: "data_governance_quality", label: "Data Governance, Quality & Lineage", boundary: "Ownership/stewardship, catalogs, lineage, definitions, quality controls, retention and governance processes. Privacy obligations belong elsewhere when primary." },
    Category { id: "business_intelligence_analytics", label: "Business Intelligence & Analytics", boundary: "Dashboards, metrics, reporting, analytical practices and decision-support outputs. Excludes underlying platform and engineering implementation." },
    Category { id: "ai_machine_learning", label: "AI & Machine Learning Engineering", boundary: "Technical model implementation/operation: data/model pipelines, training, inference, evaluation, deployment and MLOps. Excludes enterprise AI policy/portfolio governance." },
    Category { id: "ai_strategy_adoption_governance", label: "AI Strategy, Adoption & Governance", boundary: "AI strategy, use-case portfolio, adoption, operating model, policy, risk oversight and governance. Excludes individual model implementation." },
    Category { id: "company_overview_strategy", label: "Company Overview & Strategy", boundary: "Company operating model, structure, market position and corporate strategy. Excludes technology-specific strategy and product roadmap." },
    Category { id: "customers_commercial_operations", label: "Customers & Commercial Operations", boundary: "Customers/revenue, sales/delivery operations, customer contracts/commercial terms and service model. Excludes technical service architecture and internal technology vendors." },
    Category { id: "financials_technology_spend", label: "Financials & Technology Spend", boundary: "Financial performance and technology economics: budgets, actuals, allocations, forecasts and run/change costs." },
    Category { id: "ma_history_integration", label: "M&A History & Integration", boundary: "Prior acquisitions, integration approach/outcomes/operating models and realized/planned synergies. Excludes current-deal logistics." },
    Category { id: "organization_talent", label: "Organization & Talent", boundary: "Organization charts, leadership, headcount, roles, skills, locations and staffing, including technology workforce composition." },
    Category { id: "legal_intellectual_property", label: "Legal & Intellectual Property", boundary: "Technology/content ownership and rights, patents, trademarks, claims, encumbrances and IP obligations. Includes open-source legal obligations; commercial software entitlements belong in Technology Vendors & Licensing." },
    Category { id: "deal_administration_scope", label: "Deal Administration & Scope", boundary: "Transaction logistics/process: scope, request lists, schedules, data-room administration and coordination. Excludes substantive findings." },
    Category { id: "management_interviews_evidence", label: "Management Interviews & Evidence", boundary: "Interview transcripts/notes, management responses and evidence logs capturing source evidence without synthesizing conclusions." },
    Category { id: "diligence_findings_assessments", label: "Diligence Findings & Assessments", boundary: "Synthesized judgments, risks, strengths, gaps, ratings and assessment outputs. Primary source evidence/technical inventories use their relevant subject category." },
    Category { id: "remediation_investment_planning", label: "Remediation & Investment Planning", boundary: "Diligence-driven remediation, estimates, sequencing, investment and post-close improvement plans. Ordinary product roadmaps remain product roadmap." },
];

/// Parsed chunks are supplied in sequence order; only a bounded prefix is copied.
pub(super) fn classification_text(chunks: &[DocumentChunk]) -> (String, bool) {
    let mut text = String::new();
    for chunk in chunks.iter().filter(|chunk| !chunk.text.trim().is_empty()) {
        let separator = if text.is_empty() { "" } else { "\n\n" };
        let remaining = MAX_TEXT_BYTES - text.len();
        if remaining <= separator.len() {
            return (text, true);
        }
        let mut end = chunk.text.len().min(remaining - separator.len());
        while !chunk.text.is_char_boundary(end) {
            end -= 1;
        }
        if end > 0 {
            text.push_str(separator);
            text.push_str(&chunk.text[..end]);
        }
        if end < chunk.text.len() {
            return (text, true);
        }
    }
    (text, false)
}

fn questions(common: &str) -> [DecisionQuestion; 2] {
    let question = |name, instruction, sentinel, description| DecisionQuestion {
        kind: "choice",
        name,
        instructions: format!("{common}\n\n{instruction}"),
        choices: CATEGORIES
            .iter()
            .map(|category| DecisionChoice {
                value: category.id,
                description: format!("{}: {}", category.label, category.boundary),
            })
            .chain(std::iter::once(DecisionChoice {
                value: sentinel,
                description: String::from(description),
            }))
            .collect(),
    };
    [
        question("primary_category", "Choose the narrowest category matching the document's primary purpose and decision it informs. Use no_match when no listed category is supported.", "no_match", "No supported category"),
        question("secondary_category", "Choose one distinct, substantial additional subject beyond the main purpose. Use none when absent; incidental mentions do not qualify. Decide from the evidence independently of the other answer.", "none", "No distinct material secondary subject"),
    ]
}

pub(super) async fn classify(
    openai: &OpenAiClient,
    capacity: &Semaphore,
    text: &str,
    text_truncated: bool,
) -> Result<DocumentClassification, String> {
    if text.is_empty() {
        return Ok(DocumentClassification {
            primary_category_id: None,
            secondary_category_id: None,
            text_truncated: false,
        });
    }
    let _permit = capacity
        .acquire()
        .await
        .map_err(|_| "provider request concurrency control is shutting down".to_string())?;
    let answers = openai
        .decide(
            text,
            &questions(openai.prompts().prompt(PromptId::DocumentClassification)),
        )
        .await?;
    normalize(answers, text_truncated)
}

fn normalize(
    answers: Vec<DecisionAnswer>,
    text_truncated: bool,
) -> Result<DocumentClassification, String> {
    let invalid = || "OpenAI document classification returned invalid answers".to_string();
    let mut primary = None;
    let mut secondary = None;
    for answer in answers {
        let DecisionAnswer::Choice { name, choice } = answer else {
            return Err(invalid());
        };
        let destination = match name.as_str() {
            "primary_category"
                if primary.is_none() && (choice == "no_match" || known_category(&choice)) =>
            {
                &mut primary
            }
            "secondary_category"
                if secondary.is_none() && (choice == "none" || known_category(&choice)) =>
            {
                &mut secondary
            }
            _ => return Err(invalid()),
        };
        *destination = Some(choice);
    }
    let primary = primary.ok_or_else(invalid)?;
    let secondary = secondary.ok_or_else(invalid)?;
    let primary_category_id = (primary != "no_match").then_some(primary);
    let secondary_category_id = (primary_category_id.is_some()
        && secondary != "none"
        && primary_category_id.as_ref() != Some(&secondary))
    .then_some(secondary);
    Ok(DocumentClassification {
        primary_category_id,
        secondary_category_id,
        text_truncated,
    })
}

fn known_category(id: &str) -> bool {
    CATEGORIES.iter().any(|category| category.id == id)
}

/// Checks normalized upstream or stored metadata, after that data exists.
pub(crate) fn validate_classification(value: &DocumentClassification) -> Result<(), &'static str> {
    if value
        .primary_category_id
        .as_deref()
        .is_some_and(|id| !known_category(id))
        || value
            .secondary_category_id
            .as_deref()
            .is_some_and(|id| !known_category(id))
        || (value.primary_category_id.is_none() && value.secondary_category_id.is_some())
        || (value.primary_category_id.is_some()
            && value.primary_category_id == value.secondary_category_id)
    {
        return Err("invalid document classification");
    }
    Ok(())
}

#[cfg(test)]
#[path = "../../../../tests/unit/domains/documents/ingestion/classification_tests.rs"]
mod tests;
