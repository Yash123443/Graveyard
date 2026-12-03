import type { ReactElement } from "react";

interface HauntedTitleProps {
  className?: string;
}

export default function HauntedTitle({ className }: HauntedTitleProps): ReactElement {
  const cls = className ? `haunted-title ${className}` : "haunted-title";
  return (
    <h1 id="ws-title" className={cls} aria-label="Repository Autopsy">
      <span className="haunted-line haunted-line--first">
        <span className="haunted-drip haunted-drip--base haunted-drip--r">R</span>epositor
        <span className="haunted-drip haunted-drip--desc haunted-drip--y1">y</span>
      </span>{" "}
      <span className="haunted-line haunted-line--second">
        <span className="haunted-drip haunted-drip--base haunted-drip--a">A</span>uto
        <span className="haunted-drip haunted-drip--desc haunted-drip--p">p</span>sy
      </span>
    </h1>
  );
}
