"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { localHref } from "@/lib/i18n";
import { useI18n } from "./I18n";

/** next/link that keeps the visitor in their language. Write the English address. */
export default function Link({ href, ...props }: Omit<ComponentProps<typeof NextLink>, "href"> & { href: string }) {
  return <NextLink href={localHref(useI18n().lang, href)} {...props} />;
}
