import { describe, expect, it } from "vitest";
import type { AgentComponent } from "@ui-sdk/react/agent";
import { planUiCommand } from "@/lib/ui-agent";

const MOCK_SNAPSHOT: AgentComponent[] = [
  {
    ref: "c1",
    component: "select",
    label: "Highlight severity filter",
    value: "all",
    actions: ["setValue", "setOpen"],
  },
  {
    ref: "c2",
    component: "tabs",
    label: "Data view mode",
    value: "table",
    actions: ["setValue"],
  },
  {
    ref: "c3",
    component: "tabs",
    label: "Image inspector mode",
    value: "inspect",
    actions: ["setValue"],
  },
  {
    ref: "c4",
    component: "slider",
    label: "PDF zoom",
    value: [100],
    actions: ["setValue"],
  },
  {
    ref: "c5",
    component: "button",
    label: "Next PDF page",
    actions: ["press"],
  },
  {
    ref: "c6",
    component: "input",
    label: "Filter rows",
    value: "",
    actions: ["setValue", "clear"],
  },
] as unknown as AgentComponent[];

describe("ui-agent createAgent() command planner", () => {
  it("plans severity select filter commands", () => {
    const plan = planUiCommand("filter to critical", MOCK_SNAPSHOT);
    expect(plan).not.toBeNull();
    expect(plan?.steps).toEqual([{ ref: "c1", action: "setValue", args: ["critical"] }]);
  });

  it("plans tab switches for chart view and crop mode", () => {
    const chartPlan = planUiCommand("switch to chart view", MOCK_SNAPSHOT);
    expect(chartPlan?.steps).toEqual([{ ref: "c2", action: "setValue", args: ["chart"] }]);

    const cropPlan = planUiCommand("switch to crop mode", MOCK_SNAPSHOT);
    expect(cropPlan?.steps).toEqual([{ ref: "c3", action: "setValue", args: ["crop"] }]);
  });

  it("plans slider zoom and PDF pagination actions", () => {
    const zoomPlan = planUiCommand("zoom to 135", MOCK_SNAPSHOT);
    expect(zoomPlan?.steps).toEqual([{ ref: "c4", action: "setValue", args: [[135]] }]);

    const nextPlan = planUiCommand("next page", MOCK_SNAPSHOT);
    expect(nextPlan?.steps).toEqual([{ ref: "c5", action: "press" }]);
  });

  it("plans text filter input commands", () => {
    const searchPlan = planUiCommand("filter rows checkout", MOCK_SNAPSHOT);
    expect(searchPlan?.steps).toEqual([{ ref: "c6", action: "setValue", args: ["checkout"] }]);
  });
});
