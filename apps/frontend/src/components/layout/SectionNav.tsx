import { useLocation } from "preact-iso";
import "./SectionNav.scss";

export interface Section {
  path: string;
  label: string;
}

interface SectionNavProps {
  label: string;
  sections: Section[];
}

export function SectionNav({ label, sections }: SectionNavProps) {
  const { path } = useLocation();

  return (
    <nav class="section-nav" aria-label={label}>
      {sections.map((section) => (
        <a
          key={section.path}
          href={section.path}
          aria-current={path === section.path ? "page" : undefined}
        >
          {section.label}
        </a>
      ))}
    </nav>
  );
}

export function sectionTitle(
  page: string,
  sections: Section[],
  path: string,
): string {
  const section = sections.find((candidate) => candidate.path === path);
  if (section === undefined || section === sections[0]) return page;

  return `${section.label}, ${page}`;
}
