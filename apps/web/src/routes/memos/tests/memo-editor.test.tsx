// Author: Brijesh Dave <https://github.com/brijeshdave>
// Starting from a template, writing to several people, and the notes that go in.
import { READY_MEMO_TEMPLATES, memoSettingsSchema } from "@reportly/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  createMemo: vi.fn(),
  createMemos: vi.fn(),
  updateMemo: vi.fn(),
  fetchMemo: vi.fn(),
  fetchMemoPeople: vi.fn(),
  fetchMemoFigures: vi.fn(),
  fetchMemoSettings: vi.fn(),
  fetchMemoEvidence: vi.fn(),
  fetchMemoTemplates: vi.fn(),
  fetchOpenNotes: vi.fn(),
}));
const navigate = vi.hoisted(() => vi.fn());
vi.mock("@/services/memos.js", () => api);
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));

import { MemoEditor } from "@/routes/memos/memo-editor.js";

const person = (id: string, name: string) => ({ id, name, designation: null });
const figures = {
  ...{ notes: 1, overdueTasks: 0, lateTasks: 0, missedRoutines: 0, attention: false },
  ...{ memos: 1, lastLevel: "reminder", suggestedLevel: "warning" },
};
const note = (id: string, personId: string, text: string) => ({
  ...{ id, personId, personName: personId, authorName: "Me", type: "Conduct", day: "2026-12-01" },
  ...{ text, createdAt: "2026-12-01T00:00:00.000Z", memoId: null, mayEdit: true },
});
const A = "9b2f6a0e-0c56-4f8e-9d5a-0d4c3a1b2c3d";
const B = "1b2f6a0e-0c56-4f8e-9d5a-0d4c3a1b2c3d";

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchMemoPeople.mockResolvedValue([person("a", "Asha"), person("b", "Bina")]);
  api.fetchMemoFigures.mockResolvedValue([{ ...person("a", "Asha"), ...figures }]);
  api.fetchMemoSettings.mockResolvedValue(memoSettingsSchema.parse({}));
  api.fetchMemoEvidence.mockResolvedValue({
    from: "2026-12-01",
    to: "2026-12-02",
    tasks: [],
    late: [],
    routines: [],
    activity: null,
  });
  api.fetchMemoTemplates.mockResolvedValue(READY_MEMO_TEMPLATES);
  api.fetchOpenNotes.mockResolvedValue([note(A, "a", "Came late"), note(B, "b", "Was rude")]);
});
const show = (to?: string) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoEditor to={to} />
    </QueryClientProvider>,
  );

it("fills in from a template, and asks before it writes over words of yours", async () => {
  show("a");
  expect(await screen.findByText(/Suggested: warning/)).toBeInTheDocument();
  const pick = await screen.findByLabelText("Start from a template");
  await userEvent.selectOptions(pick, "conduct");
  expect(screen.getByLabelText("Subject")).toHaveValue("Your conduct at work");
  expect(screen.getByLabelText("Level")).toHaveValue("warning");
  // Untouched, so another may simply take its place.
  await userEvent.selectOptions(pick, "final");
  expect(screen.getByLabelText("Subject")).toHaveValue("Final warning");
  await userEvent.type(screen.getByLabelText("Subject"), " to you");
  await userEvent.selectOptions(pick, "conduct");
  expect(screen.getByLabelText("Subject")).toHaveValue("Final warning to you");
  await userEvent.click(screen.getByRole("button", { name: "Replace" }));
  expect(screen.getByLabelText("Subject")).toHaveValue("Your conduct at work");
});

it("writes to several at once, and drops the notes of anybody taken off", async () => {
  api.createMemos.mockResolvedValue({ batchId: "x", memos: 2 });
  show("a");
  await userEvent.selectOptions(await screen.findByLabelText("Start from a template"), "conduct");
  await userEvent.click(await screen.findByLabelText(/Came late/));
  expect(screen.queryByLabelText(/Was rude/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "To" }));
  await userEvent.click(screen.getByRole("option", { name: "Bina" }));
  await userEvent.click(screen.getByLabelText(/Was rude/));
  await userEvent.click(screen.getByRole("button", { name: "Save 2 drafts" }));
  expect(api.createMemos).toHaveBeenCalledWith(
    expect.objectContaining({ recipientIds: ["a", "b"], noteIds: [A, B] }),
  );
  expect(navigate).toHaveBeenCalledWith(
    expect.objectContaining({ to: "/memos/batches/$batchId", params: { batchId: "x" } }),
  );
  const [asha] = screen.getAllByRole("option", { name: "Asha" }).filter((o) => o.dataset.label);
  await userEvent.click(asha!);
  api.createMemo.mockResolvedValue({ id: "m" });
  await userEvent.click(screen.getByRole("button", { name: "Save draft" }));
  expect(api.createMemo).toHaveBeenCalledWith(
    expect.objectContaining({ recipientId: "b", noteIds: [B] }),
  );
});
