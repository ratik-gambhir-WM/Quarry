import { useState } from "react";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "../ui/accordion";
import { Badge } from "../ui/badge";
import { SearchField } from "../ui/search-field";
import "./deal-scope.css";

export function DealScopeView({ questions }: { questions: readonly string[] }) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLocaleLowerCase();
  const visibleQuestions = questions
    .map((question, index) => ({ question, index }))
    .filter(({ question }) => question.toLocaleLowerCase().includes(search));
  const count = search
    ? `${visibleQuestions.length} of ${questions.length} questions`
    : `${questions.length} ${questions.length === 1 ? "question" : "questions"}`;

  return (
    <section aria-labelledby="key-questions-heading" className="deal-scope flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-4 border-b border-outline-variant/70 px-5 py-5 sm:px-8 sm:py-6">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="type-h3 text-text-main" id="key-questions-heading">Key Questions</h1>
            <Badge variant="outline" role="status">{count}</Badge>
          </div>
          <p className="mt-1.5 text-xs text-muted">Questions extracted from submitted SOW</p>
        </div>
        <SearchField
          aria-label="Search questions"
          placeholder="Search questions"
          clearLabel="Clear question search"
          containerClassName="w-full sm:w-64"
          disabled={questions.length === 0}
          value={query}
          onValueChange={setQuery}
        />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 sm:px-8 sm:py-5">
        {questions.length === 0 ? (
          <p className="py-8 text-sm text-muted">No key questions were extracted from the submitted source files.</p>
        ) : visibleQuestions.length === 0 ? (
          <p className="py-8 text-sm text-muted">No questions match your search. Try another term or clear the search.</p>
        ) : null}
        <Accordion type="multiple" defaultValue={["question-0"]} asChild>
          <ol aria-label="Key questions" className="grid gap-2">
            {visibleQuestions.map(({ question, index }) => (
              <AccordionItem key={index} value={`question-${index}`} asChild>
                <li className="scope-question min-w-0 border border-transparent border-b-outline-variant/50 data-[state=open]:rounded-lg data-[state=open]:border-outline-variant/60 data-[state=open]:bg-surface-container-low">
                  <AccordionTrigger headingLevel={2} className="scope-question-trigger grid w-full grid-cols-[2rem_minmax(0,1fr)_1rem] items-start gap-3 rounded-lg px-3 py-4 text-left font-normal outline-none [@media(hover:hover)]:hover:no-underline focus-visible:ring-2 focus-visible:ring-primary sm:px-4">
                    <span aria-hidden="true" className="text-xs leading-6 tabular-nums text-muted">{String(index + 1).padStart(2, "0")}</span>
                    <span className="max-w-[100ch] min-w-0 break-words text-sm leading-6 text-text-main sm:text-[15px]">{question}</span>
                  </AccordionTrigger>
                  <AccordionContent className="scope-question-body px-3 pb-0 sm:px-4">
                    <div className="ml-11 border-t border-outline-variant/60 pb-5 pt-4">
                      <p className="text-xs font-medium text-text-main">Answer</p>
                      <p className="mt-2 text-sm leading-6 text-muted">No answer yet.</p>
                    </div>
                  </AccordionContent>
                </li>
              </AccordionItem>
            ))}
          </ol>
        </Accordion>
      </div>
    </section>
  );
}
