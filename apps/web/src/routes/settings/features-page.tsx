// Author: Brijesh Dave <https://github.com/brijeshdave>
// Every optional feature, switched on or off per company. Superadmin only.
import { FEATURE_SWITCHES, type FeatureId } from "@reportly/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ErrorAlert } from "@/components/ui/error-alert.js";
import { Spinner } from "@/components/ui/form.js";
import { Badge, Button, Card, PageHeader } from "@/components/ui/primitives.js";
import { queryKeys } from "@/lib/queries.js";
import { fetchFeatures, setFeature } from "@/services/settings.js";

const FEATURES_KEY = ["features"] as const;

export function FeaturesPage() {
  const queryClient = useQueryClient();
  const companies = useQuery({ queryKey: FEATURES_KEY, queryFn: fetchFeatures });

  const save = useMutation({
    mutationFn: (v: { companyId: string; featureId: FeatureId; enabled: boolean }) =>
      setFeature(v.companyId, v.featureId, v.enabled),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: FEATURES_KEY });
      await queryClient.invalidateQueries({ queryKey: ["companies"] });
      // The sidebar reads the switches off the session.
      await queryClient.invalidateQueries({ queryKey: queryKeys.session });
    },
  });

  if (companies.isLoading) return <Spinner />;
  if (companies.error) return <ErrorAlert error={companies.error} />;

  return (
    <>
      <PageHeader
        title="Features"
        description="What each company uses. Switching a feature off hides it from everyone there and deletes nothing — its records come back when it does."
      />
      {save.error ? <ErrorAlert error={save.error} /> : null}

      <div className="flex max-w-4xl flex-col gap-4">
        {FEATURE_SWITCHES.map((feature) => (
          <Card key={feature.id} className="p-6">
            <h2 className="text-sm font-semibold">{feature.label}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{feature.description}</p>
            <ul className="mt-4 divide-y divide-border border-t border-border">
              {(companies.data ?? []).map((company) => {
                const on = company.features[feature.id];
                return (
                  <li
                    key={company.companyId}
                    className="flex items-center justify-between gap-4 py-2.5"
                  >
                    <span className="text-sm">{company.companyName}</span>
                    <span className="flex items-center gap-3">
                      <Badge tone={on ? "success" : "neutral"}>{on ? "On" : "Off"}</Badge>
                      <Button
                        size="sm"
                        variant={on ? "secondary" : "primary"}
                        disabled={save.isPending}
                        aria-label={`Switch ${feature.label} ${on ? "off" : "on"} for ${company.companyName}`}
                        onClick={() =>
                          save.mutate({
                            companyId: company.companyId,
                            featureId: feature.id,
                            enabled: !on,
                          })
                        }
                      >
                        {on ? "Switch off" : "Switch on"}
                      </Button>
                    </span>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
