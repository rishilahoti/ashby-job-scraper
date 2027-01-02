// Every other language: the English pages rendered again. They read the language from the
// address (lib/i18n/server.ts), so the files here only repeat the exports, and the settings
// Next has to find in the file itself. dynamicParams: an unknown first segment is a 404.
import { TRANSLATIONS } from "@/lib/i18n";

export { default, generateMetadata } from "../(en)/layout";

export const generateStaticParams = () => TRANSLATIONS.map((lang) => ({ lang }));
