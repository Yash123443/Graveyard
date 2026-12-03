interface ProcessionEntry {
  id: number;
  label: string;
}

interface ProcessionProps {
  history: ProcessionEntry[];
}

export default function Procession({ history }: ProcessionProps) {
  if (history.length === 0) return null;
  const recent = history.slice(-4);
  const lastIndex = recent.length - 1;

  return (
    <ol className="procession" aria-label="Recent stage changes, oldest to latest">
      {recent.map((entry, index) => (
        <li key={entry.id} aria-current={index === lastIndex ? "step" : undefined}>
          <span>{entry.label}</span>
        </li>
      ))}
    </ol>
  );
}
