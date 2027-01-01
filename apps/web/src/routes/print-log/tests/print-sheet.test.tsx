// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the sheet works out as you type, and that a refusal loses nothing.
import type { PrintSheet } from "@reportly/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { PrintSheetTab } from "@/routes/print-log/print-sheet.js";
import { ApiError } from "@/services/http.js";
import { fetchPrintSheet, savePrintSheet, setPrinterCounter } from "@/services/print-log.js";

vi.mock("@/services/print-log.js", () => ({
  fetchPrintSheet: vi.fn(),
  savePrintSheet: vi.fn(),
  removePrintReading: vi.fn(),
  setPrinterCounter: vi.fn(),
}));
vi.mock("@/components/can.js", () => ({ usePermission: () => true }));

const row = (deviceId: string, name: string, previous: PrintSheet["rows"][0]["previous"]) => ({
  deviceId,
  name,
  assetTag: null,
  identifier: null,
  model: name === "Laser" ? "M1005" : null,
  counterSet: null,
  typeName: null,
  locationName: null,
  departmentName: null,
  previous,
  reading: null,
});

beforeEach(() => {
  vi.mocked(savePrintSheet).mockReset();
  vi.mocked(fetchPrintSheet).mockResolvedValue({
    day: "2026-12-23",
    today: "2026-12-23",
    open: true,
    rows: [row("a", "Laser", { pages: 1000, day: "2026-12-21" }), row("b", "Label", null)],
  } as PrintSheet);
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PrintSheetTab />
    </QueryClientProvider>,
  );
});

const type = async (name: string, value: string) =>
  fireEvent.change(await screen.findByLabelText(`Counter for ${name}`), { target: { value } });

it("works out the pages, and says when they cover more than a day", async () => {
  await type("Laser", "1,250");
  expect(screen.getByText("250")).toBeTruthy();
  expect(screen.getByText("over 2 days")).toBeTruthy();
  expect(screen.getByText("21-12-2026")).toBeTruthy();
});

it("offers a reset only once the counter has gone backwards", async () => {
  await type("Laser", "1001");
  expect(screen.queryByLabelText("Counter reset")).toBeNull();
  await type("Laser", "12");
  expect(screen.getByLabelText("Counter reset")).toBeTruthy();
});

it("sends only what was typed, and keeps it when the sheet is refused", async () => {
  vi.mocked(savePrintSheet).mockRejectedValue(
    new ApiError(
      400,
      {
        error: {
          code: "VALIDATION",
          message: "Check the counters.",
          fields: { a: "Lower than the last reading of 1,000." },
        },
      },
      null,
    ),
  );
  await type("Laser", "900");
  fireEvent.click(screen.getByRole("button", { name: "Save 1 counter" }));
  await waitFor(() =>
    expect(savePrintSheet).toHaveBeenCalledWith("2026-12-23", {
      entries: [{ deviceId: "a", pages: 900, reset: false, note: null }],
    }),
  );
  expect(await screen.findByText(/Lower than the last reading/)).toBeTruthy();
  expect((screen.getByLabelText("Counter for Laser") as HTMLInputElement).value).toBe("900");
});

it("says until when a counter can be changed, and that another is locked", async () => {
  const reading = {
    ...{ id: "r", pages: 5, reset: false, note: null, readByName: "Asha", source: "daily" },
    ...{ enteredAt: "2026-12-23T05:00:00.000Z", correctedByName: null, correctedAt: null },
  };
  const until = "2026-12-23T06:00:00.000Z";
  cleanup();
  vi.mocked(fetchPrintSheet).mockResolvedValue({
    day: "2026-12-23",
    today: "2026-12-23",
    open: true,
    rows: [
      { ...row("a", "Laser", null), reading: { ...reading, editable: true, editableUntil: until } },
      { ...row("b", "Label", null), reading: { ...reading, editable: false, editableUntil: null } },
    ],
  } as PrintSheet);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PrintSheetTab />
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/You can change it until/)).toBeInTheDocument();
  expect(screen.getByText("Locked")).toBeInTheDocument();
  expect(screen.getByLabelText("Counter for Laser")).toBeEnabled();
  expect(screen.getByLabelText("Counter for Label")).toBeDisabled();
});

it("narrows the list by model, and saves what was typed out of sight", async () => {
  await type("Label", "40");
  expect(screen.getByText("M1005")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  fireEvent.click(screen.getByRole("button", { name: /^Model/ }));
  fireEvent.click(screen.getByRole("option", { name: "M1005" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));
  expect(screen.queryByLabelText("Counter for Label")).toBeNull();
  expect(screen.getByLabelText("Counter for Laser")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save 1 counter" }));
  await waitFor(() =>
    expect(savePrintSheet).toHaveBeenCalledWith("2026-12-23", {
      entries: [{ deviceId: "b", pages: 40, reset: false, note: null }],
    }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Remove the Model filter" }));
  expect(screen.getByLabelText("Counter for Label")).toBeTruthy();
});

it("sets a counter lower than the last without asking anything else", async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Set the counter of Laser" }));
  fireEvent.change(screen.getByLabelText(/Counter now/), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: "Set counter" }));
  await waitFor(() =>
    expect(setPrinterCounter).toHaveBeenCalledWith("a", { pages: 12, note: null }),
  );
});
