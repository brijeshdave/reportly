// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the person a memo is to can do with it, and what they are not offered.
import type { MemoDetail } from "@reportly/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  fetchMemo: vi.fn(),
  acknowledgeMemo: vi.fn(),
  replyToMemo: vi.fn(),
  closeMemo: vi.fn(),
  withdrawMemo: vi.fn(),
  issueMemo: vi.fn(),
  discardMemo: vi.fn(),
  createMemo: vi.fn(),
  updateMemo: vi.fn(),
  fetchMemoPeople: vi.fn(),
  fetchMemoSettings: vi.fn(),
  fetchMemoEvidence: vi.fn(),
  createMemos: vi.fn(),
  fetchMemoFigures: vi.fn(),
  fetchMemoTemplates: vi.fn(),
  fetchOpenNotes: vi.fn(),
}));
vi.mock("@/services/memos.js", () => api);
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/memos">{children}</a>,
  useNavigate: () => vi.fn(),
}));

import { MemoPage } from "@/routes/memos/memo-page.js";

const nothing = {
  edit: false,
  acknowledge: false,
  reply: false,
  close: false,
  withdraw: false,
  followUp: false,
};
const memo: MemoDetail = {
  id: "m1",
  number: 7,
  status: "issued",
  type: "Irregularity",
  level: "warning",
  subject: "Attendance",
  recipientId: "u1",
  recipientName: "Asha",
  issuerId: "u2",
  issuerName: "Ravi",
  createdAt: "2026-12-01T05:00:00.000Z",
  issuedAt: "2026-12-01T05:00:00.000Z",
  acknowledgedAt: null,
  repliedAt: null,
  replyBy: null,
  followUpOn: null,
  outcome: null,
  batchId: null,
  notes: [],
  follows: null,
  companyName: "Acme",
  recipientDesignation: null,
  issuerDesignation: "Manager",
  body: "Please be on time.",
  evidenceWanted: null,
  evidence: null,
  reply: null,
  closedAt: null,
  closedNote: null,
  withdrawnAt: null,
  withdrawnReason: null,
  may: { ...nothing, acknowledge: true },
};
const show = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoPage memoId="m1" />
    </QueryClientProvider>,
  );

beforeEach(() => vi.clearAllMocks());

describe("a memo to me", () => {
  it("can be acknowledged without a reply, and replied to afterwards", async () => {
    api.fetchMemo.mockResolvedValue(memo);
    const read = {
      ...memo,
      status: "acknowledged",
      acknowledgedAt: "2026-12-02T05:00:00.000Z",
      may: { ...nothing, reply: true },
    };
    api.acknowledgeMemo.mockResolvedValue(read);
    show();
    await userEvent.click(await screen.findByRole("button", { name: "I have read this" }));
    expect(api.acknowledgeMemo).toHaveBeenCalledWith("m1", null);
    const send = await screen.findByRole("button", { name: "Send reply" });
    expect(send).toBeDisabled();
    api.replyToMemo.mockResolvedValue({ ...read, reply: "Sorry", may: nothing });
    await userEvent.type(screen.getByLabelText("Reply"), "Sorry");
    await userEvent.click(send);
    expect(api.replyToMemo).toHaveBeenCalledWith("m1", "Sorry");
    expect(await screen.findByText("Reply from Asha")).toBeInTheDocument();
  });

  it("offers nothing its writer would have, and prints with its number", async () => {
    api.fetchMemo.mockResolvedValue(memo);
    show();
    expect(await screen.findByText(/Acme · Memo no\. 7/)).toBeInTheDocument();
    for (const name of ["Edit", "Issue memo", "Close memo", "Withdraw this memo"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });
});
