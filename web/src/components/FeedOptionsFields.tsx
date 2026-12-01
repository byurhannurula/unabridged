import type { FeedFilters, FeedOptions, LinkMode } from '../api.ts';

type Props = { value: FeedOptions; onChange: (next: FeedOptions) => void };

const lines = (value: string) => value.split('\n');
const joined = (terms: string[]) => terms.join('\n');

/** How items are written out: count, links and fallbacks. */
export function OutputFields({ value, onChange }: Props) {
  const set = <K extends keyof FeedOptions>(key: K, next: FeedOptions[K]) => onChange({ ...value, [key]: next });
  return (
    <>
      <div className="field-row">
        <label className="field">
          <span className="field-label">Articles per fetch</span>
          <input
            type="number"
            min={1}
            max={100}
            value={value.max}
            onChange={(e) => set('max', Number(e.target.value) || 10)}
          />
        </label>
        <label className="field">
          <span className="field-label">Links in articles</span>
          <select value={value.links} onChange={(e) => set('links', e.target.value as LinkMode)}>
            <option value="preserve">Keep links</option>
            <option value="footnotes">Move to footnotes</option>
            <option value="remove">Remove links</option>
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={value.exclude} onChange={(e) => set('exclude', e.target.checked)} />
        Leave out articles when full text cannot be found
      </label>
      <label className="check">
        <input type="checkbox" checked={value.summary} onChange={(e) => set('summary', e.target.checked)} />
        Keep the short excerpt as the item description
      </label>
    </>
  );
}

/** Which items are kept, checked before any page is fetched. */
export function FilterFields({ value, onChange }: Props) {
  const setFilter = <K extends keyof FeedFilters>(key: K, next: FeedFilters[K]) =>
    onChange({ ...value, filters: { ...value.filters, [key]: next } });
  return (
    <>
      <div className="field-row">
        <label className="field">
          <span className="field-label">Only items that mention</span>
          <textarea
            rows={3}
            value={joined(value.filters.include)}
            onChange={(e) => setFilter('include', lines(e.target.value))}
          />
        </label>
        <label className="field">
          <span className="field-label">Leave out items that mention</span>
          <textarea
            rows={3}
            value={joined(value.filters.exclude)}
            onChange={(e) => setFilter('exclude', lines(e.target.value))}
          />
        </label>
      </div>
      <label className="field narrow-field">
        <span className="field-label">Leave out items older than (days)</span>
        <input
          type="number"
          min={1}
          placeholder="No limit"
          value={value.filters.maxAgeDays ?? ''}
          onChange={(e) => setFilter('maxAgeDays', e.target.value ? Number(e.target.value) : null)}
        />
      </label>
    </>
  );
}

export const FILTER_HELP = 'One word or phrase per line. Matching ignores case and checks title and text.';

/** Output options and filters together, for the compact Add feed drawer. */
export function FeedOptionsFields(props: Props) {
  return (
    <>
      <OutputFields {...props} />
      <fieldset className="filters">
        <legend>Filters</legend>
        <p className="small muted">{FILTER_HELP}</p>
        <FilterFields {...props} />
      </fieldset>
    </>
  );
}
