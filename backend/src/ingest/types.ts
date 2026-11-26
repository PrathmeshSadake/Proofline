export type Block = {
  kind: "text" | "table";
  text: string;
  page: number | null;
  heading: string | null;
};


export type ParsedDoc = {
    title: string;
    blocks: Block[];
}