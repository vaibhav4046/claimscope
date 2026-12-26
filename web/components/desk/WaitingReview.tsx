import Link from "next/link";
import { connection } from "next/server";
import { feedbackDir, fileStore } from "@/lib/feedback/store";
import { plural } from "@/lib/format";

/** How many items wait for a reviewer. Read at request time, so it is never a build-time number. */
export async function WaitingReview() {
  await connection();
  const dir = feedbackDir();
  if (dir === null) {
    return <p className="text-sm text-ink-2">This server keeps no review queue. The Docker setup in the README runs one.</p>;
  }
  const waiting = fileStore(dir)
    .list()
    .filter((item) => item.status === "pending").length;
  return (
    <p className="text-sm text-ink">
      {waiting === 0 ? "Nothing is waiting for a reviewer." : `${plural(waiting, "item")} waiting for a reviewer.`}{" "}
      <Link href="/review">Open the review queue</Link>
    </p>
  );
}
