import { NeedsYou } from './NeedsYou';
import { People } from './People';
import { Reasons } from './Reasons';
import type { SectionProps } from './useFlow';
import './sections.css';

export function Sections({ flow, filters, setFilters }: SectionProps) {
  const { page, shown, epoch } = flow;
  if (!page) return null;
  const read = { page, shown, epoch };
  return (
    <>
      <NeedsYou {...read} />
      <Reasons {...read} />
      <People {...read} filters={filters} setFilters={setFilters} />
    </>
  );
}
