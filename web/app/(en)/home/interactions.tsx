"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  DesktopIcon, HamburgerMenuIcon, MoonIcon, PauseIcon, PlayIcon, StarFilledIcon, SunIcon,
} from "@radix-ui/react-icons";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { GitHubIcon, GITHUB_REPO, useGitHubStars } from "@/components/GitHubBadge";
import { useI18n } from "@/components/I18n";
import LanguagePicker from "@/components/LanguagePicker";
import Link from "@/components/LocalLink";
import { THEME_NAME, nextTheme, useTheme } from "@/components/ThemeProvider";
import styles from "./home.module.css";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export function HomeActions() {
  const { t } = useI18n();
  const stars = useGitHubStars();
  const { theme, setTheme } = useTheme();
  const ThemeIcon = { dark: MoonIcon, light: SunIcon, system: DesktopIcon }[theme];
  const menu = useRef<HTMLDivElement>(null);

  const github = (
    <a href={GITHUB_REPO} target="_blank" rel="noopener noreferrer" aria-label={t("Star this project on GitHub")}
      className="inline-flex min-w-20 items-center gap-1.5 text-sm font-medium tabular-nums">
      <GitHubIcon className="size-5" />
      <StarFilledIcon aria-hidden className="size-3.5" />
      {stars?.toLocaleString("en-US") ?? "GitHub"}
    </a>
  );
  const toggle = (
    <button type="button" className="flex cursor-pointer items-center gap-2 p-2"
      aria-label={`${t("Theme")}: ${t(THEME_NAME[theme])} → ${t(THEME_NAME[nextTheme(theme)])}`}
      onClick={() => setTheme(nextTheme(theme))}>
      <ThemeIcon className="size-[18px]" aria-hidden />
      <span className="lg:hidden">{t("Theme")}: {t(THEME_NAME[theme])}</span>
    </button>
  );

  return (
    <>
      <div className="hidden items-center gap-4 lg:flex">{github}{toggle}</div>
      <LanguagePicker buttonClass="p-2" menuClass={styles.languages} linkClass="hover:bg-[var(--line)]" />
      <button type="button" className="order-last cursor-pointer p-2 lg:hidden" aria-label={t("Open menu")} popoverTarget="home-menu">
        <HamburgerMenuIcon className="size-5" />
      </button>
      <div ref={menu} id="home-menu" popover="auto" className={styles.menu}>
        <nav aria-label="Mobile" onClick={() => menu.current?.hidePopover()}>
          <a href="#how-it-works">{t("How it works")}</a>
          <Link href="/insights">{t("Hiring insights")}</Link>
          <a href="#faq">{t("FAQ")}</a>
          {github}
        </nav>
        {toggle}
      </div>
    </>
  );
}

export function CompanyStrip({ logos }: { logos: string[] }) {
  const { t } = useI18n();
  const [paused, setPaused] = useState(false);
  const Control = paused ? PlayIcon : PauseIcon;

  return (
    <section aria-label={t("Companies with active jobs")} className="relative border-y border-[var(--line)] py-8 md:py-10">
      <div dir="ltr" className={styles.strip}>
        <div className={styles.track} style={paused ? { animationPlayState: "paused" } : undefined}>
          {[0, 1].map((copy) => (
            <div key={copy} aria-hidden={copy === 1} className="flex shrink-0 items-center justify-around">
              {logos.map((name) => (
                <span key={name} className="mx-7 inline-flex items-center gap-2 text-xl font-semibold tracking-[-0.045em] lg:mx-10 lg:text-2xl">
                  <Image src={`/companies/${name.toLowerCase()}.svg`} alt="" width={28} height={28} />
                  {name}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>
      <button type="button" onClick={() => setPaused(!paused)} aria-label={paused ? t("Play company list") : t("Pause company list")}
        className="absolute top-1/2 end-2 -translate-y-1/2 cursor-pointer rounded-full bg-[var(--page)] p-3 motion-reduce:hidden">
        <Control aria-hidden />
      </button>
    </section>
  );
}

export function GuideMotion({ children }: { children: ReactNode }) {
  const guide = useRef<HTMLDivElement>(null);
  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add("(prefers-reduced-motion: no-preference)", () => {
      const section = guide.current!;
      gsap.from(section.querySelectorAll("h2 span"), {
        opacity: 0.6, y: 8, stagger: 0.15, ease: "none",
        scrollTrigger: { trigger: section, start: "top 100%", end: "top 82%", scrub: true },
      });
      for (const image of section.querySelectorAll("img")) {
        gsap.timeline({
          scrollTrigger: { trigger: image.parentElement, start: "top bottom", end: "bottom top", scrub: true },
        })
          .from(image, { scale: 0.8, opacity: 0.2, duration: 0.22 })
          .to(image, { opacity: 0.2, duration: 0.17 }, 0.83);
      }
    });
    return () => media.revert();
  }, { scope: guide });
  return <div ref={guide}>{children}</div>;
}
