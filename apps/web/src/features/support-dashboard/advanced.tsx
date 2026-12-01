"use client";

import {
  CheckSquare,
  FileText,
  LayoutDashboard,
  Settings,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { Button } from "../../components/ui/button.js";
import type { AppView } from "../../components/layout/app-shell.js";

const ADVANCED_VIEWS: readonly {
  readonly id: AppView;
  readonly label: string;
  readonly description: string;
  readonly icon: LucideIcon;
}[] = [
  {
    id: "overview",
    label: "Workflow overview",
    description: "See your existing workflow activity and health.",
    icon: LayoutDashboard,
  },
  {
    id: "builder",
    label: "Workflow Builder",
    description: "Create and edit visual workflows.",
    icon: Workflow,
  },
  {
    id: "documents",
    label: "Documents and reports",
    description: "Manage workspace files and existing reports.",
    icon: FileText,
  },
  {
    id: "workflow-history",
    label: "Workflow History",
    description: "Inspect previous workflow runs and details.",
    icon: Workflow,
  },
  {
    id: "approvals",
    label: "Approval Center",
    description: "Review report approvals and support reply decisions.",
    icon: CheckSquare,
  },
  {
    id: "settings",
    label: "Settings",
    description: "Manage your workspace and account settings.",
    icon: Settings,
  },
];

export function AdvancedView({
  onNavigate,
}: {
  readonly onNavigate: (view: AppView) => void;
}) {
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div>
        <h2 className="text-2xl font-semibold">Advanced</h2>
        <p className="mt-1 text-sm text-[#686876]">
          Existing workflow tools are still available here.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {ADVANCED_VIEWS.map((view) => {
          const Icon = view.icon;
          return (
            <section
              key={view.id}
              className="group rounded-2xl border border-[#e6e6ee] bg-white p-5 shadow-[0_1px_2px_rgb(20_18_32/0.04),0_8px_24px_rgb(20_18_32/0.03)] transition-shadow hover:shadow-md sm:p-6"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f2effc] text-[#6d4aff]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">{view.label}</h3>
                  <p className="mt-1 text-sm text-[#686876]">{view.description}</p>
                  <Button
                    className="mt-4"
                    variant="outline"
                    onClick={() => onNavigate(view.id)}
                  >
                    Open
                  </Button>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
