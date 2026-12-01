import { extractArticle } from '../extract/extractor.ts';
import { parseSiteConfig } from './parse.ts';

export type RuleTest = { url: string; contains: string[] };

export type RuleTestResult = RuleTest & {
  passed: boolean;
  method: string;
  words: number;
  missing: string[];
  error: string | null;
};

const MAX_TESTS = 5;

/** test_contains lines belong to the test_url above them. */
export function parseRuleTests(source: string): RuleTest[] {
  const tests: RuleTest[] = [];
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    const match = /^(test_url|test_contains)\s*:\s*(.+)$/.exec(line);
    if (!match) continue;
    if (match[1] === 'test_url') tests.push({ url: match[2].trim(), contains: [] });
    else tests.at(-1)?.contains.push(match[2].trim());
  }
  return tests;
}

function plainText(html: string | null): string {
  return (html ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Run a rule's own test URLs. A test passes when the rule's body XPath matched (if it has one)
 * and every test_contains string is in the result.
 */
export async function runRuleTests(source: string): Promise<RuleTestResult[]> {
  const rules = parseSiteConfig(source);
  const results: RuleTestResult[] = [];
  for (const test of parseRuleTests(source).slice(0, MAX_TESTS)) {
    const result = await extractArticle({ url: test.url, ruleOverride: rules });
    const text = plainText(result.content);
    const missing = test.contains.filter(
      (needle) => !text.includes(needle) && !(result.content ?? '').includes(needle),
    );
    const usedRule = rules.body.length === 0 || result.method === 'siteconfig';
    results.push({
      ...test,
      passed: !result.error && usedRule && missing.length === 0 && Boolean(result.content),
      method: result.method,
      words: result.wordCount,
      missing,
      error: result.error ?? (usedRule ? null : 'The rule’s body XPath matched nothing'),
    });
  }
  return results;
}
