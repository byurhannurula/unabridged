import type { ReactNode } from 'react';
import type { ExtractResult } from '../api.ts';
import { ArticleFrame, duration, Facts, MethodTag, Notice } from './ui.tsx';

/** Steps can repeat, so key each by its text and how often that text has appeared so far. */
function withKeys(steps: string[]): { key: string; step: string }[] {
  const seen = new Map<string, number>();
  return steps.map((step) => {
    const count = (seen.get(step) ?? 0) + 1;
    seen.set(step, count);
    return { key: `${step}#${count}`, step };
  });
}

function isProblem(step: string): boolean {
  return step.startsWith('Error') || step.includes('did not match');
}

/** What one extraction did, step by step, and the article it produced. */
export function ExtractionReport({ result, actions }: { result: ExtractResult; actions?: ReactNode }) {
  return (
    <>
      <div className="result-head">
        <h2>{result.title ?? 'Untitled'}</h2>
        <Facts
          items={[
            ['Result', <MethodTag key="m" method={result.method} />],
            ['Words', result.wordCount.toLocaleString()],
            ['Pages', result.pages],
            ['Time', duration(result.durationMs)],
          ]}
        />
      </div>
      <ol className="steps">
        {withKeys(result.steps).map(({ key, step }) => (
          <li key={key} className={isProblem(step) ? 'text-error' : undefined}>
            {step}
          </li>
        ))}
      </ol>
      {actions}
      {result.content ? (
        <ArticleFrame html={result.content} title="Extracted article" />
      ) : (
        <Notice tone="error">{result.error ?? 'No content found.'}</Notice>
      )}
    </>
  );
}
