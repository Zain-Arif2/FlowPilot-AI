import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  BookOpenCheck,
  FileText,
  MessageSquareText,
  ShieldCheck,
} from "lucide-react";

export function LandingHero() {
  return (
    <section
      aria-labelledby="landing-hero-heading"
      className="relative overflow-hidden bg-[#121118] bg-[radial-gradient(ellipse_at_top_right,rgba(109,74,255,0.2),transparent_55%)] pb-16 pt-14 text-white sm:pb-20 sm:pt-20 lg:pb-24 lg:pt-24"
    >
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_0.95fr] lg:gap-14 lg:px-8">
        <div className="max-w-2xl">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-[#c8bbff]">
            <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
            AI-assisted support review
          </p>
          <h1
            id="landing-hero-heading"
            className="mt-5 text-4xl font-semibold leading-tight tracking-tight text-white sm:text-5xl sm:leading-[1.1] lg:text-[3.5rem]"
          >
            Turn customer complaints into replies your team can review.
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-[#d0ceda] sm:text-lg">
            AI-assisted reply drafts from your own FAQ. A person approves every reply;
            nothing is sent automatically.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/signup"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#6d4aff] px-6 text-sm font-semibold text-white shadow-[0_6px_24px_rgb(109_74_255/0.3)] transition-colors hover:bg-[#5b3be0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8bbff]"
            >
              Get started
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="#how-it-works"
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-6 text-sm font-semibold text-[#f0eff5] transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c8bbff]"
            >
              See how it works
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          <p className="mt-5 text-xs text-[#aaa8b8]">
            Your team stays in control from draft to decision.
          </p>
        </div>

        <div
          role="group"
          aria-labelledby="product-preview-heading"
          className="mx-auto w-full max-w-xl rounded-2xl border border-white/10 bg-[#1a1822]/95 p-4 shadow-[0_24px_80px_rgb(0_0_0/0.35)] sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#6d4aff]/15 text-[#c8bbff]">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-medium text-[#aaa8b8]">
                  ILLUSTRATIVE PREVIEW
                </p>
                <h2
                  id="product-preview-heading"
                  className="mt-0.5 text-sm font-semibold text-white"
                >
                  Support reply review
                </h2>
              </div>
            </div>
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-[#c8c6d2]">
              Sample data
            </span>
          </div>

          <div className="mt-4 rounded-xl border border-white/10 bg-[#121118] p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#aaa8b8]">
              Customer complaint
            </p>
            <p className="mt-2 text-sm leading-relaxed text-[#efedf5]">
              “My delivery arrived later than expected.”
            </p>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="min-w-0 rounded-xl border border-[#6d4aff]/30 bg-[#6d4aff]/10 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#d4caff]">
                <BookOpenCheck className="h-4 w-4" aria-hidden="true" />
                Sample FAQ excerpt
              </div>
              <p className="mt-2 break-words text-sm leading-relaxed text-[#e1deeb]">
                “Delivery estimates can vary by location.”
              </p>
            </div>
            <div className="min-w-0 rounded-xl border border-white/10 bg-[#121118] p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#c8c6d2]">
                <MessageSquareText className="h-4 w-4" aria-hidden="true" />
                Reply draft
              </div>
              <p className="mt-2 break-words text-sm leading-relaxed text-[#efedf5]">
                “Thanks for letting us know. We’re sorry your delivery was delayed.”
              </p>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-300/20 bg-amber-300/10 px-4 py-3 text-sm text-amber-100">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            Ready for a person to review
          </div>
        </div>
      </div>
    </section>
  );
}
