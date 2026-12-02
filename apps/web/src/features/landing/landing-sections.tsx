import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  CheckCircle2,
  Download,
  FileText,
  FileUp,
  MessageSquareText,
  ShieldCheck,
  Star,
  UsersRound,
} from "lucide-react";
import { FlowPilotLogo } from "../../components/brand/flowpilot-logo.js";
import { Card } from "../../components/ui/card.js";

const FEATURES = [
  {
    icon: FileUp,
    title: "Complaint-to-draft workflow",
    description:
      "Add complaint files and your FAQ to prepare an analysis report and reply drafts for review.",
  },
  {
    icon: BookOpenCheck,
    title: "FAQ evidence beside replies",
    description:
      "Review relevant FAQ excerpts with each draft. Missing support and unsupported claims are flagged for attention.",
  },
  {
    icon: ShieldCheck,
    title: "Human approval stays in control",
    description:
      "Edit, approve, or reject drafts. Approval records a decision; FlowPilot does not send replies automatically.",
  },
  {
    icon: UsersRound,
    title: "Roles for your team",
    description:
      "Members can prepare analyses and edit drafts. Admins and reviewers can approve or reject replies.",
  },
  {
    icon: FileText,
    title: "Workspace-scoped data isolation",
    description:
      "Documents, analyses, and replies are associated with a workspace; membership and role determine access.",
  },
  {
    icon: Star,
    title: "Restaurant Review Analyzer",
    description:
      "Classify and filter up to 100 restaurant reviews, then download results as CSV. Results are not saved.",
  },
] as const;

const STEPS = [
  {
    title: "Upload complaints and FAQ",
    description:
      "Choose the customer complaint files and the FAQ your team uses as its source of support information.",
  },
  {
    title: "Agents find evidence",
    description:
      "The analysis prepares findings and FAQ excerpts to give your team context for the reply drafts.",
  },
  {
    title: "Review and edit drafts",
    description:
      "Check the evidence, review any flags, and update a suggested reply before a decision.",
  },
  {
    title: "Approve and download report",
    description:
      "Record an approval decision and download the analysis report when your review is complete.",
  },
] as const;

export function LandingSections() {
  return (
    <>
      <section
        id="features"
        aria-labelledby="features-heading"
        className="scroll-mt-20 border-b border-[#e6e6ee] bg-white py-16 sm:py-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#5b3be0]">
              Features
            </p>
            <h2
              id="features-heading"
              className="mt-2 text-2xl font-semibold tracking-tight text-[#18181f] sm:text-4xl"
            >
              Helpful context, clear human decisions
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#5e5d6e] sm:text-base">
              Bring complaint analysis, FAQ evidence, and team review into one
              workspace.
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card
                  key={feature.title}
                  className="h-full border-[#e6e6ee] bg-[#fafafe] p-5 sm:p-6"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f2effc] text-[#6d4aff]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-[#18181f]">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5e5d6e]">
                    {feature.description}
                  </p>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      <section
        id="how-it-works"
        aria-labelledby="how-it-works-heading"
        className="scroll-mt-20 bg-[#f8f8fa] py-16 sm:py-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#5b3be0]">
              How it works
            </p>
            <h2
              id="how-it-works-heading"
              className="mt-2 text-2xl font-semibold tracking-tight text-[#18181f] sm:text-4xl"
            >
              From source material to reviewed report
            </h2>
          </div>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((step, index) => (
              <li key={step.title}>
                <Card className="h-full border-[#e6e6ee] bg-white p-5 sm:p-6">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f2effc] text-sm font-semibold text-[#5b3be0]">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-[#18181f]">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#5e5d6e]">
                    {step.description}
                  </p>
                </Card>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section
        id="restaurant-review-analyzer"
        aria-labelledby="restaurant-review-heading"
        className="scroll-mt-20 border-t border-[#e6e6ee] bg-white py-16 sm:py-20"
      >
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-4 sm:px-6 lg:grid-cols-[1fr_auto] lg:gap-16 lg:px-8">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-widest text-[#5b3be0]">
              A separate review tool
            </p>
            <h2
              id="restaurant-review-heading"
              className="mt-2 text-2xl font-semibold tracking-tight text-[#18181f] sm:text-3xl"
            >
              Restaurant Review Analyzer
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#5e5d6e] sm:text-base">
              Classify restaurant reviews by sentiment and category. Results are
              temporary and are not saved to the database.
            </p>
            <ul className="mt-5 space-y-3">
              <li className="flex items-start gap-3 text-sm text-[#4c4b59]">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#5b3be0]"
                  aria-hidden="true"
                />
                Paste one review per line, up to 100 reviews.
              </li>
              <li className="flex items-start gap-3 text-sm text-[#4c4b59]">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#5b3be0]"
                  aria-hidden="true"
                />
                Review and filter sentiment and category results.
              </li>
              <li className="flex items-start gap-3 text-sm text-[#4c4b59]">
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#5b3be0]"
                  aria-hidden="true"
                />
                Download the results as a CSV; they are not saved.
              </li>
            </ul>
            <Link
              href="/reviews"
              className="mt-7 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#6d4aff] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#5b3be0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d4aff]"
            >
              Try review analyzer
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <Card className="w-full max-w-sm border-[#e6e6ee] bg-[#fafafe] p-5 sm:p-6">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f2effc] text-[#6d4aff]">
                <MessageSquareText className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-[#18181f]">Review results</p>
                <p className="text-xs text-[#686876]">Illustrative output</p>
              </div>
            </div>
            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#e6e6ee] bg-white px-3 py-2.5">
                <span className="text-sm text-[#4c4b59]">Sentiment</span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800">
                  Positive
                </span>
              </div>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#e6e6ee] bg-white px-3 py-2.5">
                <span className="text-sm text-[#4c4b59]">Category</span>
                <span className="rounded-full bg-[#f2effc] px-2.5 py-1 text-xs font-medium text-[#5b3be0]">
                  Service
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#d6d3e2] px-3 py-2.5 text-xs text-[#686876]">
                <Download className="h-4 w-4 text-[#6d4aff]" aria-hidden="true" />
                CSV export available
              </div>
            </div>
          </Card>
        </div>
      </section>

      <section className="border-t border-[#e6e6ee] bg-[#f8f8fa] py-14 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#5b3be0]">
            Your team stays in control
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#18181f] sm:text-3xl">
            Start with the complaints and FAQ you already have
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#5e5d6e] sm:text-base">
            Prepare a report and reply drafts, then let your team review every decision.
          </p>
          <Link
            href="/signup"
            className="mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#6d4aff] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#5b3be0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d4aff]"
          >
            Get started
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <footer className="bg-[#16151c] py-8 text-[#b5b3c4] sm:py-10">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div className="max-w-sm">
            <Link
              href="/"
              aria-label="FlowPilot AI home"
              className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#c8bbff]"
            >
              <FlowPilotLogo variant="dark" size="sm" />
            </Link>
            <p className="mt-2 text-xs leading-relaxed">
              AI-assisted support drafts with evidence and human review.
            </p>
          </div>
          <nav
            aria-label="Footer navigation"
            className="flex flex-wrap gap-x-5 gap-y-3 text-sm"
          >
            <Link
              href="#features"
              className="rounded-md hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8bbff]"
            >
              Features
            </Link>
            <Link
              href="#how-it-works"
              className="rounded-md hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8bbff]"
            >
              How it works
            </Link>
            <Link
              href="/reviews"
              className="rounded-md hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8bbff]"
            >
              Review analyzer
            </Link>
            <Link
              href="/login"
              className="rounded-md hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8bbff]"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="rounded-md hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8bbff]"
            >
              Get started
            </Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
