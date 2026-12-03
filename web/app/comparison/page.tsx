import { redirect } from "next/navigation";

// The two-plan comparison was replaced by the run history page.
export default function Comparison() {
  redirect("/runs");
}
