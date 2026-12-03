import { definePlugin } from "pairz";

export default definePlugin({ name: "manual", views: { "order.history": () => "History" } });
