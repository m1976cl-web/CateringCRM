import { useEffect, useMemo, useRef, useState } from "react";
import { api, type EventDetail, type EventSummary } from "./api";
import {
  defaultConsolidatedRange,
  filterEventsForRange,
} from "../shared/consolidatedOps";
import type { EventStatus } from "../shared/types";

export function useConsolidatedEvents(
  events: readonly EventSummary[],
  initialRange?: { start?: string | null; end?: string | null },
) {
  const defaults = useMemo(() => defaultConsolidatedRange(), []);
  const [startDate, setStartDate] = useState(
    () => (initialRange?.start && /^\d{4}-\d{2}-\d{2}$/.test(initialRange.start) ? initialRange.start : defaults.start),
  );
  const [endDate, setEndDate] = useState(
    () => (initialRange?.end && /^\d{4}-\d{2}-\d{2}$/.test(initialRange.end) ? initialRange.end : defaults.end),
  );
  const [includeDrafts, setIncludeDrafts] = useState(true);
  const [detailsById, setDetailsById] = useState<Map<number, EventDetail>>(() => new Map());
  const [excludedIds, setExcludedIds] = useState<Set<number>>(() => new Set());
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailError, setDetailError] = useState("");
  const loadedRef = useRef<Set<number>>(new Set());

  const statuses = useMemo<EventStatus[]>(
    () => (includeDrafts ? ["borrador", "cotizado", "confirmado"] : ["cotizado", "confirmado"]),
    [includeDrafts],
  );

  const rangeEvents = useMemo(
    () => filterEventsForRange(events, { startDate, endDate, statuses }),
    [events, startDate, endDate, statuses],
  );

  useEffect(() => {
    const missing = rangeEvents.map((e) => e.id).filter((id) => !loadedRef.current.has(id));
    if (missing.length === 0) return;

    let alive = true;
    setLoadingDetails(true);
    setDetailError("");
    void (async () => {
      try {
        const fetched = await Promise.all(missing.map((id) => api.getEvent(id)));
        if (!alive) return;
        for (const row of fetched) loadedRef.current.add(row.id);
        setDetailsById((prev) => {
          const next = new Map(prev);
          for (const row of fetched) next.set(row.id, row);
          return next;
        });
      } catch (err) {
        if (alive) {
          setDetailError(
            err instanceof Error ? err.message : "No se pudieron cargar los menús del rango.",
          );
        }
      } finally {
        if (alive) setLoadingDetails(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [rangeEvents]);

  const selectedEvents = useMemo(
    () =>
      rangeEvents
        .filter((ev) => !excludedIds.has(ev.id))
        .map((ev) => detailsById.get(ev.id))
        .filter((ev): ev is EventDetail => Boolean(ev)),
    [rangeEvents, excludedIds, detailsById],
  );

  function toggleEvent(id: number, checked: boolean) {
    setExcludedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return {
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    includeDrafts,
    setIncludeDrafts,
    rangeEvents,
    selectedEvents,
    excludedIds,
    toggleEvent,
    loadingDetails,
    detailError,
  };
}
