---
title: Rows Guide
---

This quick guide will discuss the different ways you can retrieve and interact with row objects in TanStack Table.

## Where to Get Rows From

There are multiple `table` instance APIs you can use to retrieve rows from the table instance.

### table.getRow

If you need to access a specific row by its `id`, you can use the `table.getRow` table instance API.

```js
const row = table.getRow(rowId)
```

### Row Models

The `table` instance generates `row` objects and stores them in useful arrays called ["Row Models"](./row-models). This is discussed in much more detail in the [Row Models Guide](./row-models), but here are the most common ways you may access the row models.

#### Render Rows

```jsx
<tbody>
  {table.getRowModel().rows.map((row) => (
    <tr key={row.id}>{/* ... */}</tr>
  ))}
</tbody>
```

#### Get Selected Rows

```js
const selectedRows = table.getSelectedRowModel().rows
```

## Row Objects

Every row object contains row data and many APIs to either interact with the table state or extract cells from the row based on the state of the table.

### Row IDs

Every row object has an `id` property that makes it unique within the table instance. By default the `row.id` is the same as the `row.index` that is created in the row model. However, it can be useful to override each row's `id` with a unique identifier from the row's data. You can use the `getRowId` table option to do this.

```js
const table = useTable({
  features,
  columns,
  data,
  getRowId: (originalRow) => originalRow.uuid, // override the row.id with the uuid from the original row's data
})
```

> [!NOTE]
> In some features like grouping and expanding, the `row.id` will have an additional string appended to it.

Use a stable `getRowId` when keeping row selection across data refreshes that can return rows in a different order. For example, with this [four-row service request CSV](https://spreadsheettoapp.ai/examples/service-requests.csv), selecting `SR-104` with the default IDs stores the key `0`. If you replace `data` with the CSV rows in reverse order, key `0` now points to `SR-107`. With `getRowId: (row) => row.RequestID`, the selection stays on `SR-104`.

Sorting the same input rows with TanStack Table's sorting feature changes their display order while keeping their original row IDs.

### Row Numbers and Display Indexes

When displaying a row-number column, use `row.getDisplayIndex()` instead of `row.index`. The display index follows the table's current logical display order, including filtering, grouping, sorting, and expansion. `row.index` is the row's position within its parent array when the row is created, so it does not change to reflect the current display pipeline.

```js
const rowNumberColumn = columnHelper.display({
  id: 'rowNumber',
  header: '#',
  cell: ({ row }) => {
    const displayIndex = row.getDisplayIndex()
    return displayIndex === -1 ? '' : displayIndex + 1
  },
})
```

`row.getDisplayIndex()` returns a zero-based index before pagination, or `-1` when the row is not present in the current display order.

> Never read `row._displayIndexCache` directly. It is an internal implementation cache that can be stale until display order is recomputed. `row.getDisplayIndex()` refreshes and validates the cached position before returning it.

### Access Row Values

The recommended way to access data values from a row is to use either the `row.getValue` or `row.renderValue` APIs. Using either of these APIs will cache the results of the accessor functions and keep rendering efficient. The only difference between the two is that `row.renderValue` will return either the value or the `renderFallbackValue` if the value is undefined, whereas `row.getValue` will return the value or `undefined` if the value is undefined.

```js
// Access data from any of the columns
const firstName = row.getValue('firstName') // read the row value from the firstName column
const renderedLastName = row.renderValue('lastName') // render the value from the lastName column
```

> [!NOTE]
> `cell.getValue` and `cell.renderValue` are shortcuts for the `row.getValue` and `row.renderValue` APIs, respectively.

### Access Original Row Data

For every row object, you can access the original corresponding `data` that was passed to the table instance via the `row.original` property. None of the data in the `row.original` will have been modified by the accessors in your column definitions, so if you were doing any sort of data transformations in your accessors, those will not be reflected in the `row.original` object.

```js
// Access any data from the original row
const firstName = row.original.firstName // { firstName: 'John', lastName: 'Doe' }
```

## Sub Rows

If you are using either grouping or expanding features, your rows may contain sub-rows or parent row references. This is discussed in much more detail in the [Expanding Guide](../framework/react/guide/expanding), but here is a quick overview of useful properties and methods for working with sub-rows.

- `row.subRows`: An array of sub-rows for the row.
- `row.depth`: The depth of the row (if nested or grouped) relative to the root row array. 0 for root level rows, 1 for child rows, 2 for grandchild rows, etc.
- `row.parentId`: The unique ID of the parent row for the row (The row that contains this row in its subRows array).
- `row.getParentRow`: Returns the parent row for the row, if it exists.
- `table.getMaxSubRowDepth()`: Returns the deepest structural depth in the core row model. The result is memoized until the core row model changes.

## More Row APIs

Depending on the features that you are using for your table, there are dozens more useful APIs for interacting with rows. See each feature's respective API docs or guide for more information.
