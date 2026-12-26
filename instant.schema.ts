import { i } from '@instantdb/core';
// Every change to a table is a new row. `key` is "<code>:<version>" and unique,
// so when two phones act at once the database accepts one and refuses the other.
export default i.schema({ entities: { versions: i.entity({ key: i.string().unique().indexed(), code: i.string().indexed(), v: i.number().indexed(), s: i.string() }) } });
