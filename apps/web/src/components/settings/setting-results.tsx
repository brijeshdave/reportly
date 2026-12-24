// Author: Brijesh Dave <https://github.com/brijeshdave>
// What the Settings search found. Each opens at the setting itself.
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { searchSettings } from "@/components/settings/setting-search.js";
import { Card } from "@/components/ui/primitives.js";
import { sessionQuery } from "@/lib/queries.js";

const MOST = 60;
const ROW = "block w-full px-4 py-2.5 text-left hover:bg-muted";

export function SettingResults({
  query,
  onOpen,
}: {
  query: string;
  onOpen: (section: string, anchor: string) => void;
}) {
  const { data: session } = useSuspenseQuery(sessionQuery);
  const hits = searchSettings(query, session);
  if (hits.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        No setting matches that.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground" role="status">
        {hits.length} found{hits.length > MOST ? `, showing the first ${MOST}` : ""}
      </p>
      <Card className="overflow-hidden">
        <ul aria-label="Settings found" className="divide-y divide-border">
          {hits.slice(0, MOST).map(({ id, label, where, target }) => {
            const text = (
              <>
                <span className="block text-sm font-medium">{label}</span>
                <span className="block text-xs text-muted-foreground">{where}</span>
              </>
            );
            return (
              <li key={id}>
                {"section" in target ? (
                  <button
                    type="button"
                    className={ROW}
                    onClick={() => onOpen(target.section, target.anchor)}
                  >
                    {text}
                  </button>
                ) : (
                  <Link
                    to={target.to}
                    search={target.tab ? { tab: target.tab } : undefined}
                    className={ROW}
                  >
                    {text}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
