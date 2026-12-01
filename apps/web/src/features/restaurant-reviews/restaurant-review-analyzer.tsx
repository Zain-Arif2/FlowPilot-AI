"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import {
  RestaurantReviewBatchResponseSchema,
  type RestaurantReviewResult,
  type Workspace,
} from "@flowpilot/shared";
import { AlertCircle, Download, FileUp, LoaderCircle, Sparkles } from "lucide-react";
import { apiRequest, getErrorMessage } from "../../lib/api.js";
import { Button } from "../../components/ui/button.js";
import { useToast } from "../../components/ui/toast.js";
import {
  downloadRestaurantReviewsCsv,
  parseRestaurantReviews,
  type ParsedRestaurantReview,
} from "./review-utils.js";

const SAMPLE: readonly { rating: number; text: string }[] = [
  { rating: 1, text: "The chicken was raw in the middle and smelled sour." },
  { rating: 1, text: "We waited 90 minutes and nobody brought our food." },
  { rating: 1, text: "The table was sticky and there were crumbs everywhere." },
  {
    rating: 1,
    text: "The waiter ignored us and spoke rudely when we asked for water.",
  },
  { rating: 1, text: "They charged us twice and refused to fix the bill." },
  { rating: 3, text: "The pasta was tasty, but it arrived cold after a long wait." },
  {
    rating: 3,
    text: "Friendly staff, although the room was noisy and the prices felt high.",
  },
  {
    rating: 3,
    text: "The burger was good but the fries were soggy and the order was late.",
  },
  { rating: 3, text: "Nice decor and kind service, but our table was not clean." },
  {
    rating: 3,
    text: "Food was average; portions were generous, but drinks cost too much.",
  },
  { rating: 5, text: "The food was delicious and the staff were warm and attentive." },
  {
    rating: 5,
    text: "Every dish tasted fresh, and our server checked on us at just the right time.",
  },
  {
    rating: 4,
    text: "The grilled fish was excellent and the dining room was spotless.",
  },
  {
    rating: 5,
    text: "We had a wonderful dinner, with generous portions and fair prices.",
  },
  { rating: 5, text: "Khana bohat lazeez tha aur staff ne bohat khayal rakha." },
  {
    rating: 5,
    text: "Service was quick, the soup was hot, and the place felt welcoming.",
  },
  { rating: 4, text: "The desserts were lovely and our table was clean." },
  { rating: 5, text: "Fresh ingredients, thoughtful service, and a memorable meal." },
  { rating: 4, text: "The tea was perfect and the staff were polite." },
  {
    rating: 5,
    text: "Not only was the curry flavorful, the portions were generous too.",
  },
  {
    rating: 5,
    text: "I expected trouble, but the meal was not bad at all; it was excellent.",
  },
  { rating: 4, text: "The waiter was helpful and the menu had good options." },
  { rating: 5, text: "Everything arrived promptly and tasted wonderful." },
  { rating: 4, text: "Clean tables, fresh bread, and a very friendly welcome." },
  { rating: 5, text: "Biryani zabardast thi, aur service bhi bohat achi thi." },
  { rating: 4, text: "The coffee was rich and the cake was beautifully made." },
  { rating: 5, text: "A relaxing lunch with excellent food and attentive service." },
  { rating: 4, text: "The kitchen handled my allergy request carefully." },
  { rating: 5, text: "Our family loved the fresh naan and generous hospitality." },
  { rating: 5, text: "The dining area was immaculate and the meal was delicious." },
  { rating: 4, text: "Good value, tasty vegetables, and quick service." },
  {
    rating: 5,
    text: "The server made great recommendations and every plate was superb.",
  },
  { rating: 4, text: "Warm bread, flavorful sauce, and a pleasant atmosphere." },
  { rating: 5, text: "A lovely experience from the welcome to the final dessert." },
  { rating: 4, text: "The portions were filling and the staff were considerate." },
  { rating: 5, text: "Sab kuch bohat acha tha, khaas taur par karahi." },
  {
    rating: 5,
    text: "The food was not overcooked; it was tender and perfectly seasoned.",
  },
  { rating: 4, text: "Quick lunch, crisp salad, and a clean, comfortable room." },
  { rating: 5, text: "Excellent flavors and friendly service throughout the evening." },
  { rating: 4, text: "The soup was comforting and the prices were reasonable." },
  { rating: 5, text: "A fresh and delicious meal with genuinely kind staff." },
  { rating: 4, text: "Loved the handmade pasta and the calm atmosphere." },
  { rating: 5, text: "The restaurant was spotless and every dish was full of flavor." },
  { rating: 4, text: "Our order came quickly and the staff were attentive." },
  { rating: 5, text: "Bohat maza aya, khana fresh tha aur jagah saaf thi." },
  { rating: 4, text: "A generous lunch special with delicious fresh bread." },
  { rating: 5, text: "The dessert was excellent and the service felt thoughtful." },
  { rating: 5, text: "We were welcomed warmly and enjoyed every bite." },
  { rating: 4, text: "Clean surroundings, prompt service, and tasty food." },
  { rating: 5, text: "A great meal at a fair price; we will happily return." },
];

type SentimentFilter = "all" | "bad" | "mixed" | "good" | "needs_review";
type ReviewCategory = NonNullable<RestaurantReviewResult["category"]>;
type CategoryFilter = "all" | ReviewCategory;
const CATEGORIES: readonly ReviewCategory[] = [
  "food",
  "service",
  "cleanliness",
  "price",
  "delay",
  "other",
];
const BATCH_SIZE = 15;

export function RestaurantReviewAnalyzer({
  workspace,
}: {
  readonly workspace: Workspace;
}) {
  const { notify } = useToast();
  const [input, setInput] = useState("");
  const [results, setResults] = useState<RestaurantReviewResult[]>([]);
  const [filter, setFilter] = useState<SentimentFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState("");
  const [rows, setRows] = useState<ParsedRestaurantReview[]>([]);

  const filtered = useMemo(
    () =>
      results
        .filter((result) => {
          if (filter === "all") return true;
          if (filter === "needs_review") return result.status === "needs_review";
          return result.status === "complete" && result.sentiment === filter;
        })
        .filter(
          (result) =>
            categoryFilter === "all" || result.category === categoryFilter,
        )
        .sort((a, b) => {
          const sentimentOrder = { bad: 0, mixed: 1, good: 2 };
          const aOrder = a.status === "needs_review" ? 3 : sentimentOrder[a.sentiment!];
          const bOrder = b.status === "needs_review" ? 3 : sentimentOrder[b.sentiment!];
          return (
            aOrder - bOrder ||
            (b.severity ?? 0) - (a.severity ?? 0) ||
            a.lineNumber - b.lineNumber
          );
        }),
    [categoryFilter, filter, results],
  );

  function loadSample() {
    setInput(SAMPLE.map(({ rating, text }) => `${rating},${text}`).join("\n"));
    setResults([]);
    setError("");
    notify({
      tone: "success",
      title: "Sample loaded",
      description: "50 invented reviews are ready to analyze.",
    });
  }

  async function uploadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!/\.((txt)|(csv))$/i.test(file.name)) {
      notify({
        tone: "error",
        title: "Unsupported file",
        description: "Upload a .txt or .csv file.",
      });
      return;
    }
    if (file.size > 200_000) {
      notify({
        tone: "error",
        title: "File is too large",
        description: "Keep uploads under 200 KB.",
      });
      return;
    }
    setInput(await file.text());
    setResults([]);
    setError("");
  }

  async function analyze() {
    setError("");
    setResults([]);
    let parsed: ParsedRestaurantReview[];
    try {
      parsed = parseRestaurantReviews(input, crypto.randomUUID());
    } catch (parseError) {
      setError(
        parseError instanceof Error ? parseError.message : "Could not read reviews.",
      );
      return;
    }
    setRows(parsed);
    setProgress({ done: 0, total: parsed.length });
    setRunning(true);
    try {
      const collected: RestaurantReviewResult[] = [];
      for (let offset = 0; offset < parsed.length; offset += BATCH_SIZE) {
        const batch = parsed.slice(offset, offset + BATCH_SIZE);
        const response = await apiRequest(
          `/workspaces/${workspace.id}/reviews/analyze`,
          RestaurantReviewBatchResponseSchema,
          { method: "POST", body: { reviews: batch } },
        );
        collected.push(...response.results);
        setResults([...collected]);
        setProgress({
          done: Math.min(offset + batch.length, parsed.length),
          total: parsed.length,
        });
      }
      notify({
        tone: "success",
        title: "Analysis complete",
        description: "Unmatched AI results are marked needs review.",
      });
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      notify({
        tone: "error",
        title: "Analysis stopped",
        description: getErrorMessage(requestError),
      });
    } finally {
      setRunning(false);
    }
  }

  const counts = {
    bad: results.filter(
      (item) => item.status === "complete" && item.sentiment === "bad",
    ).length,
    mixed: results.filter(
      (item) => item.status === "complete" && item.sentiment === "mixed",
    ).length,
    good: results.filter(
      (item) => item.status === "complete" && item.sentiment === "good",
    ).length,
    needs_review: results.filter((item) => item.status === "needs_review").length,
  };
  const canAnalyze = workspace.role === "admin" || workspace.role === "member";

  return (
    <section className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">
            Workspace insights
          </p>
          <h2 className="mt-1 text-2xl font-bold text-slate-950">
            Restaurant Review Analyzer
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Classify up to 100 reviews. Results are temporary and are not saved to the
            database.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={loadSample} disabled={running}>
          <Sparkles className="h-4 w-4" aria-hidden="true" /> Load sample (50)
        </Button>
      </header>

      {!canAnalyze ? (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          Only Admin and Member roles can analyze reviews in this workspace.
        </p>
      ) : (
        <>
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <label
              htmlFor="review-input"
              className="block text-sm font-semibold text-slate-800"
            >
              Paste one review per line
            </label>
            <textarea
              id="review-input"
              value={input}
              onChange={(event) => setInput(event.currentTarget.value)}
              rows={8}
              maxLength={120_000}
              placeholder={
                "5, Delicious food and friendly service.\nThe wait was too long and the meal was cold."
              }
              className="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-900 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
            />
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                <FileUp className="h-4 w-4" aria-hidden="true" /> Upload .txt or .csv
                <input
                  type="file"
                  accept=".txt,.csv,text/plain,text/csv"
                  className="sr-only"
                  onChange={(event) => void uploadFile(event)}
                />
              </label>
              <Button
                type="button"
                onClick={() => void analyze()}
                disabled={running || !input.trim()}
              >
                {running ? (
                  <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                )}
                {running ? "Analyzing…" : "Analyze reviews"}
              </Button>
            </div>
            <p className="text-xs text-slate-500">
              Each review: 1–1,000 characters; max 100 reviews. Optional rating format:
              “5, review text” or “review text, 5”.
            </p>
          </div>

          {running ? (
            <div
              role="status"
              aria-live="polite"
              className="space-y-2 rounded-xl border border-violet-200 bg-violet-50 p-4 text-sm text-violet-900"
            >
              <div className="flex justify-between">
                <span>Analyzing reviews in small batches…</span>
                <span>
                  {progress.done}/{progress.total}
                </span>
              </div>
              <progress
                className="h-2 w-full accent-violet-600"
                value={progress.done}
                max={progress.total || 1}
              />
            </div>
          ) : null}
          {error ? (
            <div
              role="alert"
              className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                {error}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void analyze()}
                disabled={running}
              >
                Retry
              </Button>
            </div>
          ) : null}

          {results.length ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {[
                  ["Total", rows.length],
                  ["Bad", counts.bad],
                  ["Mixed", counts.mixed],
                  ["Good", counts.good],
                  ["Needs review", counts.needs_review],
                ].map(([label, count]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-slate-200 bg-white p-3"
                  >
                    <p className="text-xs text-slate-500">{label}</p>
                    <p className="mt-1 text-xl font-bold text-slate-900">{count}</p>
                  </div>
                ))}
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap gap-3">
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    Sentiment
                    <select
                      value={filter}
                      onChange={(event) =>
                        setFilter(event.currentTarget.value as SentimentFilter)
                      }
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      <option value="all">All results</option>
                      <option value="bad">Bad</option>
                      <option value="mixed">Mixed</option>
                      <option value="good">Good</option>
                      <option value="needs_review">Needs review</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    Category
                    <select
                      value={categoryFilter}
                      onChange={(event) =>
                        setCategoryFilter(
                          event.currentTarget.value as CategoryFilter,
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-3 py-2"
                    >
                      <option value="all">All categories</option>
                      {CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => downloadRestaurantReviewsCsv(filtered)}
                >
                  <Download className="h-4 w-4" aria-hidden="true" /> Download CSV
                </Button>
              </div>
              <ul className="space-y-3">
                {filtered.map((result) => (
                  <li
                    key={result.id}
                    className="rounded-xl border border-slate-200 bg-white p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-slate-500">
                        Line {result.lineNumber}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${result.status === "needs_review" ? "bg-amber-100 text-amber-900" : result.sentiment === "bad" ? "bg-rose-100 text-rose-900" : result.sentiment === "mixed" ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}
                      >
                        {result.status === "needs_review"
                          ? "Needs review"
                          : result.sentiment}
                      </span>
                      {result.category ? (
                        <span className="text-xs text-slate-600">
                          {result.category} · severity {result.severity}
                        </span>
                      ) : null}
                      {result.ratingConflict ? (
                        <span className="text-xs font-medium text-orange-800">
                          Rating conflicts with text
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-slate-900">
                      {result.text}
                    </p>
                    {result.reason ? (
                      <p className="mt-2 text-sm text-slate-600">
                        <span className="font-medium">Evidence:</span> “{result.reason}”
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
