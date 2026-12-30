import { type ChangeEvent, type FormEvent, useId, useState } from "react";
import { Badge } from "../../../../ui/src/components/Badge";
import { Button } from "../../../../ui/src/components/Button";
import { EmptyState } from "../../../../ui/src/components/EmptyState";
import { Field } from "../../../../ui/src/components/Field";
import { ListSearch, ListToolbar } from "../../../../ui/src/components/ListToolbar";
import { SegmentedControl } from "../../../../ui/src/components/SegmentedControl";
import { Select } from "../../../../ui/src/components/Select";
import { Switch } from "../../../../ui/src/components/Switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../ui/src/components/Table";
import { TextField } from "../../../../ui/src/components/TextField";
import { ToolbarMenu } from "../../../../ui/src/components/ToolbarMenu";
import { showToast } from "../../../../ui/src/lib/toasts";
import type { ExampleProps } from "./types";

type State = "connected" | "paused" | "failed";
type Show = "all" | "connected" | "failed";
interface Source {
  name: string;
  kind: string;
  state: State;
}

const KINDS = ["MongoDB", "Neo4j", "PostgreSQL", "Prometheus"];
const TONES = { connected: "quiet", paused: "outlined", failed: "danger" } as const;

const TEXT = {
  en: {
    list: "Data sources",
    search: "Search data sources",
    show: "Show",
    shows: { all: "All", connected: "Connected", failed: "Failed" },
    name: "Name",
    kind: "Type",
    state: "State",
    actions: "Actions",
    states: { connected: "Connected", paused: "Paused", failed: "Failed" },
    pause: "Pause",
    resume: "Connect",
    remove: "Delete",
    none: "Nothing found",
    noneText: "No data source matches the search and the filter.",
    reset: "Show all",
    form: "Add a data source",
    active: "Connect right away",
    add: "Add",
    missing: "Give the data source a name.",
    taken: "This name is already taken.",
    added: (name: string) => `${name} added.`,
    removed: (name: string) => `${name} deleted.`,
    sources: ["Orders", "Service map", "Billing", "Host metrics"],
  },
  de: {
    list: "Datenquellen",
    search: "Datenquellen suchen",
    show: "Zeigen",
    shows: { all: "Alle", connected: "Verbunden", failed: "Fehler" },
    name: "Name",
    kind: "Art",
    state: "Stand",
    actions: "Aktionen",
    states: { connected: "Verbunden", paused: "Pausiert", failed: "Fehler" },
    pause: "Pausieren",
    resume: "Verbinden",
    remove: "Löschen",
    none: "Nichts gefunden",
    noneText: "Keine Datenquelle passt zur Suche und zum Filter.",
    reset: "Alle zeigen",
    form: "Datenquelle hinzufügen",
    active: "Gleich verbinden",
    add: "Hinzufügen",
    missing: "Gib der Datenquelle einen Namen.",
    taken: "Diesen Namen gibt es schon.",
    added: (name: string) => `${name} hinzugefügt.`,
    removed: (name: string) => `${name} gelöscht.`,
    sources: ["Bestellungen", "Service-Karte", "Abrechnung", "Host-Metriken"],
  },
};

const STATES: readonly State[] = ["connected", "connected", "failed", "paused"];

/**
 * The start page's screen: a list of data sources to search, filter and change, and the form that
 * adds one. Everything on it is a component of the kit, put together as in Kalzit; the data lives
 * in this page only.
 */
export default function HomeScreen({ locale }: ExampleProps) {
  const text = TEXT[locale];
  const activeId = useId();
  const [sources, setSources] = useState<readonly Source[]>(() =>
    text.sources.map((name, at) => ({
      name,
      kind: KINDS[at] ?? "",
      state: STATES[at] ?? "connected",
    })),
  );
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("MongoDB");
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string>();

  const shown = sources.filter(
    (source) =>
      (show === "all" || source.state === show) &&
      source.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  function change(source: Source, state: State) {
    setSources((list) => list.map((entry) => (entry === source ? { ...entry, state } : entry)));
  }

  function remove(source: Source) {
    const before = sources;
    setSources((list) => list.filter((entry) => entry !== source));
    showToast({ message: text.removed(source.name), undo: () => setSources(before) });
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const title = name.trim();
    if (title === "") {
      setError(text.missing);
      return;
    }
    if (sources.some((source) => source.name.toLowerCase() === title.toLowerCase())) {
      setError(text.taken);
      return;
    }
    setSources((list) => [...list, { name: title, kind, state: active ? "connected" : "paused" }]);
    setName("");
    setError(undefined);
    setQuery("");
    setShow("all");
    showToast({ message: text.added(title) });
  }

  return (
    <div className="s-screen">
      <div className="s-screen__list">
        <h2 className="s-screen__title">{text.list}</h2>
        <ListToolbar label={text.list}>
          <ListSearch label={text.search} value={query} onChange={setQuery} />
          <SegmentedControl
            label={text.show}
            value={show}
            onChange={setShow}
            options={[
              { value: "all", label: text.shows.all },
              { value: "connected", label: text.shows.connected },
              { value: "failed", label: text.shows.failed },
            ]}
          />
        </ListToolbar>
        {shown.length === 0 ? (
          <EmptyState
            icon="search"
            title={text.none}
            action={{
              label: text.reset,
              look: "secondary",
              onClick: () => {
                setQuery("");
                setShow("all");
              },
            }}
          >
            {text.noneText}
          </EmptyState>
        ) : (
          <Table>
            <TableHead>
              <TableRow>
                <TableHeader>{text.name}</TableHeader>
                <TableHeader>{text.kind}</TableHeader>
                <TableHeader>{text.state}</TableHeader>
                <TableHeader actions>
                  <span className="visually-hidden">{text.actions}</span>
                </TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((source) => (
                <TableRow key={source.name}>
                  <TableCell>{source.name}</TableCell>
                  <TableCell label={text.kind} muted>
                    {source.kind}
                  </TableCell>
                  <TableCell label={text.state}>
                    <Badge tone={TONES[source.state]}>{text.states[source.state]}</Badge>
                  </TableCell>
                  <TableCell actions>
                    <div className="s-screen__actions">
                      <ToolbarMenu
                        icon="more"
                        label={`${text.actions}: ${source.name}`}
                        entries={[
                          source.state === "connected"
                            ? {
                                key: "pause",
                                label: text.pause,
                                onSelect: () => change(source, "paused"),
                              }
                            : {
                                key: "resume",
                                label: text.resume,
                                onSelect: () => change(source, "connected"),
                              },
                          {
                            key: "delete",
                            label: text.remove,
                            icon: "trash",
                            danger: true,
                            onSelect: () => remove(source),
                          },
                        ]}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <form className="s-screen__form" onSubmit={add} noValidate>
        <h2 className="s-screen__title">{text.form}</h2>
        <TextField
          label={text.name}
          value={name}
          onValueChange={(value) => {
            setName(value);
            setError(undefined);
          }}
          error={error}
          autoComplete="off"
        />
        <Field label={text.kind}>
          <Select value={kind} onChange={setKind}>
            {KINDS.map((entry) => (
              <option key={entry} value={entry}>
                {entry}
              </option>
            ))}
          </Select>
        </Field>
        <div className="s-row">
          <Switch
            aria-labelledby={activeId}
            checked={active}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setActive(event.target.checked)}
          />
          <span id={activeId}>{text.active}</span>
        </div>
        <div>
          <Button type="submit" variant="primary">
            {text.add}
          </Button>
        </div>
      </form>
    </div>
  );
}
