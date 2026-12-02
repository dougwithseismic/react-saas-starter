/*
 * Admin lists' shared pieces in the workshop (PRD 108, part C1): the bar
 * above a table, its rows, the pager under it and the inspector beside it.
 */
import { Badge, Button, Sparkline, TableCell } from "@repo/ui";
import { workshop } from "@repo/ui/workshop";
import { Plus } from "lucide-react";
import { inTable, pinnedIn } from "../design/feature-frames";
import {
  ClickableRow,
  EmptyRow,
  Fact,
  Inspector,
  ListToolbar,
  Pager,
  SelectableRow,
  Tile,
} from "./list";

const keep = () => {};

const person = {
  name: "Grace Hopper",
  email: "grace@example.com",
  role: "Admin",
  joined: "12 Mar 2026",
};

const cells = (
  <>
    <TableCell className="font-[550] text-foreground">{person.name}</TableCell>
    <TableCell>{person.email}</TableCell>
    <TableCell>
      <Badge variant="neutral">{person.role}</Badge>
    </TableCell>
  </>
);

const pages = { pageSize: 25, total: 128, onPage: keep };
const row = { onActivate: keep, children: cells };
const selectable = { selected: false, onSelect: keep, children: cells };

const facts = (
  <>
    <Fact label="Email">{person.email}</Fact>
    <Fact label="Role">{person.role}</Fact>
    <Fact label="Joined">{person.joined}</Fact>
  </>
);

export default {
  ListToolbar: workshop(ListToolbar, {
    states: {
      default: { title: "Users", total: 128, search: "", onSearch: keep },
      actions: {
        title: "Products",
        total: 24,
        search: "",
        onSearch: keep,
        children: (
          <Button>
            <Plus />
            New product
          </Button>
        ),
      },
      searched: { title: "Users", total: 3, search: "grace", onSearch: keep },
      plain: { title: "Orders" },
    },
  }),
  Pager: workshop(Pager, {
    states: {
      default: { ...pages, page: 1 },
      middle: { ...pages, page: 3 },
      last: { ...pages, page: 6 },
    },
  }),
  EmptyRow: workshop(EmptyRow, {
    frame: inTable,
    states: {
      default: { columns: 3, children: "No one has joined yet." },
      searched: { columns: 3, children: "No users match “ada”." },
    },
  }),
  ClickableRow: workshop(ClickableRow, {
    frame: inTable,
    states: {
      default: row,
      hover: row,
      focus: row,
    },
  }),
  SelectableRow: workshop(SelectableRow, {
    frame: inTable,
    states: {
      default: selectable,
      selected: { ...selectable, selected: true },
      hover: selectable,
    },
  }),
  Inspector: workshop(Inspector, {
    frame: pinnedIn(240),
    states: {
      default: { title: person.name, onClose: keep, children: facts },
      long: {
        title: "Grace Brewster Murray Hopper, Rear Admiral",
        onClose: keep,
        children: facts,
      },
    },
  }),
  Fact: workshop(Fact, {
    frame: (children) => <div className="w-65">{children}</div>,
    states: {
      default: { label: "Email", children: person.email },
      long: {
        label: "Address",
        children: "Flat 4, 221 Long Street Name, Somewhere Quite Far, AB1 2CD",
      },
    },
  }),
  Tile: workshop(Tile, {
    frame: (children) => <div className="grid max-w-60">{children}</div>,
    states: {
      default: { label: "Visitors", value: "12,480", hint: "Last 30 days" },
      chart: {
        label: "Signups",
        value: "342",
        hint: "+18% on the month before",
        children: (
          <Sparkline
            values={[12, 9, 14, 11, 18, 16, 22, 19, 25, 24, 28, 31]}
            label="Signups each day"
          />
        ),
      },
      empty: { label: "Revenue", value: "—", hint: "No sales yet" },
    },
  }),
};
