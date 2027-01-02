import { Fragment, type ReactNode } from "react";

/** Puts elements in a translated text: rich(t("Pay is {amount}."), { amount: <b>…</b> }). */
export const rich = (text: string, nodes: Record<string, ReactNode>) =>
  text.split(/\{(\w+)\}/).map((part, i) => <Fragment key={i}>{i % 2 ? nodes[part] : part}</Fragment>);
