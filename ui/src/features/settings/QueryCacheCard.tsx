import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "../../components/Button";
import { SettingCard, SettingRow } from "../../components/SettingRow";
import { useI18n } from "../../i18n/i18n";
import { formatLimitBytes } from "../../lib/bytes";
import { LoadState } from "../admin/components/Section";
import { errorText } from "../admin/errors";
import { clearQueryCache, getQueryCache, QUERY_CACHE_KEY } from "./api";

/**
 * The query cache as it is now, under its settings in Data sources: how many answers it keeps
 * and how much memory they take, how often it answered, and a way to empty it.
 */
export function QueryCacheCard() {
  const { t, language } = useI18n();
  const queryClient = useQueryClient();
  const stats = useQuery({ queryKey: QUERY_CACHE_KEY, queryFn: getQueryCache });
  const clear = useMutation({
    mutationFn: clearQueryCache,
    onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_CACHE_KEY }),
  });
  const number = new Intl.NumberFormat(language);
  const data = stats.data;
  let text: string | null = null;
  if (data !== undefined) {
    const asked = data.hits + data.misses;
    text = data.enabled
      ? t("settings.queryCache.status", {
          entries: number.format(data.entries),
          size: formatLimitBytes(data.bytes, language),
          limit: formatLimitBytes(data.maxBytes, language),
        })
      : t("settings.queryCache.off");
    if (asked > 0) {
      const rate = new Intl.NumberFormat(language, { style: "percent" }).format(data.hits / asked);
      text = `${text} ${t("settings.queryCache.hits", { rate, hits: number.format(data.hits), asked: number.format(asked) })}`;
    }
  }
  return (
    <SettingCard>
      <SettingRow
        label={t("settings.queryCache.title")}
        note={
          data === undefined ? (
            <LoadState error={stats.error} onRetry={() => void stats.refetch()} />
          ) : (
            <span role="status">{text}</span>
          )
        }
        error={clear.error === null ? undefined : errorText(t, clear.error)}
      >
        {(control) => (
          <Button
            aria-describedby={control["aria-describedby"]}
            disabled={data === undefined || data.entries === 0 || clear.isPending}
            onClick={() => clear.mutate()}
          >
            {t("settings.queryCache.clear")}
          </Button>
        )}
      </SettingRow>
    </SettingCard>
  );
}
