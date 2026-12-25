// 資料庫一次最多只給 1000 列，多的會直接不見、也不會說。會越來越多的資料（出席）要一頁一頁讀完。
export const PAGE = 1000;
type Rows = { data: unknown; error: { message: string } | null };

/** read(from, to)：讀第 from 到第 to 列。查詢一定要排序，不然兩頁之間可能重複或漏掉。 */
export async function everyRow(read: (from: number, to: number) => PromiseLike<Rows>): Promise<Rows> {
  const all: unknown[] = [];
  for (let from = 0; ; from += PAGE) {
    const r = await read(from, from + PAGE - 1);
    if (r.error) return r;
    const rows = (r.data ?? []) as unknown[];
    all.push(...rows);
    if (rows.length < PAGE) return { data: all, error: null };
  }
}
