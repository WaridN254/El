import { ArrowDown, ArrowRight, BookOpen, Globe2, UsersRound } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

import { PLATFORM_LOGO_URL, PLATFORM_NAME } from "@/lib/brand";

import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: `${PLATFORM_NAME} | An online home for your school`,
  description:
    "Set up your school website, publish courses and assessments, and manage your learners in one place.",
};

const features = [
  {
    icon: Globe2,
    title: "Your own school website",
    description: "Welcome learners with a website that carries your school’s name, colors, and course catalog.",
  },
  {
    icon: BookOpen,
    title: "Courses and assessments",
    description: "Publish lessons and learning materials, then check understanding with quizzes and assignments.",
  },
  {
    icon: UsersRound,
    title: "Learner management",
    description: "Manage enrollments, organize classes, and keep track of how learners are progressing.",
  },
];

const setupSteps = [
  {
    title: "Create your owner account",
    description: "Use your name and email to set up your school admin login.",
  },
  {
    title: "Tell us about your school",
    description: "Enter your school’s name and answer a few questions about what you teach.",
  },
  {
    title: "Set up your school website",
    description: "Open your school dashboard to customize the site and start adding courses.",
  },
];

export default function HomePage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerContent}`}>
          <Link href="/" className={styles.brand}>
            <Image src={PLATFORM_LOGO_URL} width={38} height={38} alt="" unoptimized />
            <span>{PLATFORM_NAME}</span>
          </Link>
          <nav aria-label="Main navigation" className={styles.nav}>
            <a href="#platform">Platform</a>
            <a href="#how-it-works">How it works</a>
          </nav>
          <div className={styles.headerActions}>
            <Link href="/login" className={styles.signIn}>Sign in</Link>
            <Link href="/start" className={`${styles.button} ${styles.headerRegister}`}>
              Register your school
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section aria-labelledby="landing-title" className={`${styles.container} ${styles.hero}`}>
          <div>
            <h1 id="landing-title">
              Give your school <span>an online home.</span>
            </h1>
            <p className={styles.heroDescription}>
              {PLATFORM_NAME} gives schools and training providers their own website to publish
              courses, run assessments, and manage learners in one place.
            </p>
            <div className={styles.heroActions}>
              <Link href="/start" className={styles.button}>
                Register your school <ArrowRight size={19} aria-hidden="true" />
              </Link>
              <a href="#how-it-works" className={styles.textLink}>
                How it works <ArrowDown size={17} aria-hidden="true" />
              </a>
            </div>
          </div>
          <div className={styles.heroMedia}>
            <Image
              src="/images/school-landing.webp"
              alt="An educator and two learners working together around a laptop"
              width={1448}
              height={1086}
              priority
              unoptimized
            />
          </div>
        </section>

        <section id="platform" aria-labelledby="platform-title" className={styles.platform}>
          <div className={styles.container}>
            <h2 id="platform-title">Teach and manage your school in one place</h2>
            <div className={styles.features}>
              {features.map(({ icon: Icon, title, description }) => (
                <article className={styles.feature} key={title}>
                  <div className={styles.featureIcon}><Icon size={22} aria-hidden="true" /></div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" aria-labelledby="setup-title" className={`${styles.container} ${styles.setup}`}>
          <div className={styles.setupIntro}>
            <h2 id="setup-title">How school setup works</h2>
            <Link href="/start" className={`${styles.button} ${styles.setupButton}`}>
              Register your school <ArrowRight size={19} aria-hidden="true" />
            </Link>
          </div>
          <ol className={styles.steps} role="list">
            {setupSteps.map(({ title, description }, index) => (
              <li key={title}>
                <span className={styles.stepNumber} aria-hidden="true">{index + 1}</span>
                <div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerContent}`}>
          <Link href="/" className={styles.brand}>
            <Image src={PLATFORM_LOGO_URL} width={30} height={30} alt="" unoptimized />
            <span>{PLATFORM_NAME}</span>
          </Link>
          <Link href="/login" className={styles.signIn}>School owner sign in</Link>
        </div>
      </footer>
    </div>
  );
}
