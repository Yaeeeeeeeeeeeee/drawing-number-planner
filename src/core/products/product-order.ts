import type { PlannerDatabase } from '../../db/database.js';

export type ProductOrderMove =
  | { kind: 'category'; expected: string[]; order: string[] }
  | { kind: 'product'; category: string; expected: number[]; order: number[] };

type Entry = { id: number; productCategory: string };
type Preferences = { categories: string[]; products: Record<string, number[]> };

function withPreference<T extends string | number>(items: T[], order: T[]): T[] {
  const available = new Set(items);
  const ranked = order.filter(item => available.delete(item));
  return [...ranked, ...available];
}

export class ProductOrder {
  constructor(private readonly db: PlannerDatabase) {}

  private read(): Preferences {
    const row = this.db.prepare('select payload from product_catalog_order where id=1').get() as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) as Preferences : {categories:[], products:{}};
  }

  private groups(preferences: Preferences) {
    const rows = this.db.prepare(`select id, product_category as productCategory from products
      where deleted_at is null and not exists(select 1 from product_identity_members identity
      where identity.raw_product_id=products.id and identity.canonical_product_id<>products.id)
      order by id`).all() as Entry[];
    const groups = new Map<string, number[]>();
    for (const row of rows) {
      const ids = groups.get(row.productCategory) ?? [];
      ids.push(row.id);
      groups.set(row.productCategory, ids);
    }
    return withPreference([...groups.keys()], preferences.categories).map(category => ({
      category, ids: withPreference(groups.get(category)!, Object.hasOwn(preferences.products,category) ? preferences.products[category] : []),
    }));
  }

  sort<T extends Entry>(items: T[]): T[] {
    const rank = new Map(this.groups(this.read()).flatMap(group => group.ids).map((id, index) => [id,index]));
    return items.sort((a,b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
  }

  save(move: ProductOrderMove): boolean {
    return this.db.transaction(() => {
      const preferences = this.read();
      const groups = this.groups(preferences);
      const actual = move.kind === 'category' ? groups.map(group => group.category)
        : groups.find(group => group.category === move.category)?.ids;
      const requested = new Set<string | number>(move.order);
      if (!actual || JSON.stringify(actual) !== JSON.stringify(move.expected) ||
          requested.size !== actual.length || move.order.length !== actual.length ||
          !actual.every(item => requested.has(item))) return false;
      if (move.kind === 'category') preferences.categories = move.order;
      else preferences.products = {...preferences.products, [move.category]: move.order};
      this.db.prepare('insert into product_catalog_order values(1,?) on conflict(id) do update set payload=excluded.payload').run(JSON.stringify(preferences));
      return true;
    }).immediate();
  }
}
