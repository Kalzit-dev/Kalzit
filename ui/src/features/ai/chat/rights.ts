/** What an answer needs to know of the person: which sources they may query, where they save. */
export interface SourceRights {
  orgId: string;
  mayQuery: (datasourceId: string) => boolean;
  /** The person may save dashboards and library panels. */
  maySave: boolean;
  /** The dashboard the chat is about: where a panel is saved unless another one is chosen. */
  context?: { id: string; title: string } | undefined;
}
