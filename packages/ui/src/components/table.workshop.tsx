import { workshop } from "../workshop";
import { Badge } from "./badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";

const people = [
  { name: "Grace Hopper", email: "grace@example.com", role: "Admin" },
  { name: "Alan Turing", email: "alan@example.com", role: "Member" },
  { name: "Ada Lovelace", email: "ada@example.com", role: "Member" },
];

const head = (
  <TableHeader>
    <TableRow>
      <TableHead>Name</TableHead>
      <TableHead>Email</TableHead>
      <TableHead>Role</TableHead>
    </TableRow>
  </TableHeader>
);

export default {
  Table: workshop(Table, {
    parts: ["TableHeader", "TableBody", "TableRow", "TableHead", "TableCell"],
    states: {
      default: {
        children: (
          <>
            {head}
            <TableBody>
              {people.map((person) => (
                <TableRow key={person.email}>
                  <TableCell>{person.name}</TableCell>
                  <TableCell>{person.email}</TableCell>
                  <TableCell>
                    <Badge variant="neutral">{person.role}</Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </>
        ),
      },
      hover: {
        children: (
          <>
            {head}
            <TableBody>
              <TableRow>
                <TableCell>Grace Hopper</TableCell>
                <TableCell>grace@example.com</TableCell>
                <TableCell>Admin</TableCell>
              </TableRow>
            </TableBody>
          </>
        ),
      },
      empty: {
        children: (
          <>
            {head}
            <TableBody>
              <TableRow>
                <TableCell colSpan={3}>No one has joined yet.</TableCell>
              </TableRow>
            </TableBody>
          </>
        ),
      },
    },
  }),
};
