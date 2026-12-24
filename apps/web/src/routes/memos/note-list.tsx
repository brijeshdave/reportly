// Author: Brijesh Dave <https://github.com/brijeshdave>
// Notes as a memo shows them: the day, what it was about, and what happened.
import { type MemoDetail, formatDate } from "@reportly/shared";

export function NoteList({ notes }: { notes: MemoDetail["notes"] }) {
  return (
    <ul className="space-y-2 text-sm">
      {notes.map((note) => (
        <li key={note.id}>
          <p className="text-xs text-muted-foreground">
            {formatDate(note.day)} · {note.type}
          </p>
          <p className="whitespace-pre-wrap break-words">{note.text}</p>
        </li>
      ))}
    </ul>
  );
}
