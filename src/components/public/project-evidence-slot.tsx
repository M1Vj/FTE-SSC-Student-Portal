export function ProjectEvidenceSlot({ title }: { title: string }) {
  return (
    <div
      className="project-card-slot"
      role="img"
      aria-label={`Photograph unavailable for ${title}`}
    >
      <span className="project-card-slot-glyph" aria-hidden="true">
        ▧
      </span>
    </div>
  );
}
