// Registra os widgets no canvas. Importado uma vez em main.tsx.
import { WeekGoals } from "./WeekGoals";
import { registerElement } from "../canvas/ElementView";
import { Kanban } from "./Kanban";
import { TaskCard } from "./TaskCard";
import { Portal } from "./Portal";
import { Weekly } from "./Weekly";
import { Calendar } from "./Calendar";
import { Table } from "./Table";
import { Embed } from "./Embed";
import { TaskTree } from "./TaskTree";
import { Budget } from "./Budget";
import { AssetList } from "./AssetList";

registerElement("kanban", Kanban);
registerElement("taskCard", TaskCard);
registerElement("portal", Portal);
registerElement("weekly", Weekly);
registerElement("calendar", Calendar);
registerElement("table", Table);
registerElement("embed", Embed);
registerElement("taskTree", TaskTree);
registerElement("budget", Budget);
registerElement("weekGoals", WeekGoals);
registerElement("assetList", AssetList);
