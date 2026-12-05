import { EmptyState } from "@/components/ui/States";
import { EvalSection } from "./EvalSection";

interface UnavailableProps {
  id: string;
  title: string;
  /** What could not be shown, such as "The harness scorecard". */
  what: string;
  artifact: string;
  /** The command that writes the artifact, and the folder to run it from. */
  command: string;
  folder: string;
}

/**
 * One section failed to load. The rest of the sheet still renders, and this says how to fix it.
 * The section keeps its id so the jump list still lands somewhere.
 */
export function Unavailable({ id, title, what, artifact, command, folder }: UnavailableProps) {
  return (
    <EvalSection id={id} title={title}>
      <EmptyState title={`${what} could not be loaded`}>
        <p>
          The file <code className="num">{artifact}</code> is missing or does not match its contract. In the {folder} folder, run{" "}
          <code className="num">{command}</code> to write it, then reload this page. The other sections do not depend on it.
        </p>
      </EmptyState>
    </EvalSection>
  );
}
