import { workshop } from "../workshop";
import { Avatar, AvatarGroup, Identity } from "./avatar";
import { Badge } from "./badge";

const people = [
  { name: "Grace Hopper" },
  { name: "Alan Turing" },
  { name: "Ada Lovelace" },
  { name: "Katherine Johnson" },
  { name: "Edsger Dijkstra" },
  { name: "Barbara Liskov" },
];

export default {
  Avatar: workshop(Avatar, {
    states: {
      default: { name: "Grace Hopper" },
      small: { name: "Alan Turing", size: "sm" },
      large: { name: "Ada Lovelace", size: "xl" },
      organisation: { name: "Acme Inc", shape: "square", size: "lg" },
      empty: { name: "" },
    },
  }),
  AvatarGroup: workshop(AvatarGroup, {
    states: {
      default: { people },
      few: { people: people.slice(0, 2) },
      large: { people, size: "lg", max: 3 },
      empty: { people: [] },
    },
  }),
  Identity: workshop(Identity, {
    states: {
      default: { name: "Grace Hopper", detail: "grace@example.com" },
      trailing: {
        name: "Acme Inc",
        detail: "12 members",
        shape: "square",
        trailing: <Badge variant="neutral">Owner</Badge>,
      },
      long: {
        name: "Katherine Coleman Goble Johnson, Flight Research Division",
        detail: "katherine.johnson@langley.research.example.gov",
      },
    },
  }),
};
