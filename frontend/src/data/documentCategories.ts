// Display labels for the document classification catalog owned by Axum.
const documentCategoryLabels: Readonly<Record<string, string>> = {
  "product_architecture": "Product Architecture",
  "product_infrastructure": "Product Infrastructure",
  "product_security": "Product Security",
  "sdlc": "Software Development Lifecycle (SDLC)",
  "product_portfolio_roadmap": "Product Portfolio & Roadmap",
  "technical_debt_modernization": "Technical Debt & Modernization",
  "corporate_it_infrastructure": "Corporate IT & Enterprise Systems",
  "cybersecurity": "Cybersecurity Program & Operations",
  "it_operations": "IT Operations & Service Management",
  "business_continuity_disaster_recovery": "Business Continuity & Disaster Recovery",
  "compliance_privacy": "Compliance, Privacy & Control Obligations",
  "technology_vendors_licensing": "Technology Vendors & Licensing",
  "data_architecture_infrastructure": "Data Architecture & Platforms",
  "data_engineering_integration": "Data Engineering & Integration",
  "data_governance_quality": "Data Governance, Quality & Lineage",
  "business_intelligence_analytics": "Business Intelligence & Analytics",
  "ai_machine_learning": "AI & Machine Learning Engineering",
  "ai_strategy_adoption_governance": "AI Strategy, Adoption & Governance",
  "company_overview_strategy": "Company Overview & Strategy",
  "customers_commercial_operations": "Customers & Commercial Operations",
  "financials_technology_spend": "Financials & Technology Spend",
  "ma_history_integration": "M&A History & Integration",
  "organization_talent": "Organization & Talent",
  "legal_intellectual_property": "Legal & Intellectual Property",
  "deal_administration_scope": "Deal Administration & Scope",
  "management_interviews_evidence": "Management Interviews & Evidence",
  "diligence_findings_assessments": "Diligence Findings & Assessments",
  "remediation_investment_planning": "Remediation & Investment Planning",
};

export function getDocumentCategoryLabel(categoryId: string | null | undefined): string {
  return categoryId && Object.prototype.hasOwnProperty.call(documentCategoryLabels, categoryId)
    ? documentCategoryLabels[categoryId]
    : "N/A";
}
