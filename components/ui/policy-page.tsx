export type PolicySection = {
  heading: string;
  paragraphs: string[];
};

export type PolicyReference = {
  label: string;
  href: string;
};

type PolicyPageProps = {
  title: string;
  intro: string;
  updated: string;
  sections: PolicySection[];
  contactLabel?: string;
  contactLink?: PolicyReference;
  referencesLabel?: string;
  references?: PolicyReference[];
};

export function PolicyPage({
  title,
  intro,
  updated,
  sections,
  contactLabel,
  contactLink,
  referencesLabel,
  references = [],
}: PolicyPageProps) {
  return (
    <>
      <header className="intro">
        <h1>{title}</h1>
        <p>{intro}</p>
      </header>
      <article className="panel policy-page" aria-label={title}>
        <p className="policy-updated"><time dateTime="2026-12-11">{updated}</time></p>
        {sections.map((section, index) => (
          <section className="policy-section" key={section.heading} aria-labelledby={`policy-section-${index}`}>
            <h2 id={`policy-section-${index}`}>{section.heading}</h2>
            {section.paragraphs.map((paragraph, paragraphIndex) => (
              <p key={paragraphIndex}>{paragraph}</p>
            ))}
          </section>
        ))}
        {contactLabel && contactLink && (
          <nav className="policy-contact" aria-label={contactLabel}>
            <a href={contactLink.href} target="_blank" rel="nofollow noopener noreferrer">
              {contactLink.label}
            </a>
          </nav>
        )}
        {references.length > 0 && referencesLabel && (
          <nav className="policy-references" aria-label={referencesLabel}>
            <h2>{referencesLabel}</h2>
            <ul>
              {references.map((reference) => (
                <li key={reference.href}>
                  <a href={reference.href} target="_blank" rel="nofollow noopener noreferrer">
                    {reference.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </article>
    </>
  );
}
