import { Metadata } from "next";
import ClaimTrial from "./ClaimTrial";

export const metadata: Metadata = { title: "Claim your free trial" };

export default function Page() {
  return <ClaimTrial />;
}
