import { useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import getStaffId from "./getStaffId.js";
import { mountAiWidget, withLlmFallback } from "./aiWidget.js";
import { createCrmResponder, HELP } from "./aiCrmSkills.js";

// Assistant CRM : sans LLM ni abonnement. Il passe UNIQUEMENT par le client axios
// du CRM (token en mémoire via l'intercepteur de index.jsx, mêmes routes que les
// écrans, même whitelist middleware) ; toute écriture attend un clic « Confirmer »
// — voir aiCrmSkills.js.
const crmApi = {
  // Écran Factures (getAllSale.jsx) : GET sale-invoice?…
  invoices: async () => (await axios.get("sale-invoice?page=1&count=300")).data,
  // Écran détail facture : loadSingleSale
  invoice: async (id) => (await axios.get(`sale-invoice/${encodeURIComponent(id)}`)).data,
  // loadAllCustomer / loadAllProduct
  customers: async () => (await axios.get("customer?query=all")).data,
  products: async () => (await axios.get("product?query=all")).data,
  // getSetting (société + devise par défaut)
  setting: async () => (await axios.get("setting")).data,
  // addCustomer (customerSlice)
  createCustomer: async (values) => (await axios({
    method: "post",
    headers: { Accept: "application/json", "Content-Type": "application/json;charset=UTF-8" },
    url: "customer",
    data: values,
  })).data,
  // addSale (saleSlice) : POST sale-invoice/ — même payload que AddSale.jsx, userId = membre connecté.
  createSale: async (payload) => (await axios({
    method: "post",
    headers: { Accept: "application/json", "Content-Type": "application/json;charset=UTF-8" },
    url: "sale-invoice/",
    data: { ...payload, userId: getStaffId() },
  })).data,
  // SendSaleInvoice.jsx : PDF salePDF + POST email?emailConfigName=InventoryOs (multipart)
  sendInvoice: async (sale, { receiverEmail, subject, body }) => {
    const [{ default: salePDF }, company] = await Promise.all([
      import("./salePDF.js"),
      axios.get("setting").then((r) => r.data),
    ]);
    const pdf = salePDF(sale, company, "Sale Invoice", company?.currency?.currencyName);
    const formData = new FormData();
    formData.append("receiverEmail", receiverEmail);
    formData.append("subject", subject);
    formData.append("body", body);
    formData.append("files[]", pdf, "Order Invoice.pdf");
    return (await axios({
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "multipart/form-data" },
      url: "email?emailConfigName=InventoryOs",
      data: formData,
    })).data;
  },
};

const responder = createCrmResponder(crmApi);

const CRM_AI = {
  app: "NGOLU · CRM",
  accent: "#4f46e5",
  accent2: "#4338ca",
  greeting:
    "Bonjour 👋 Je suis l’assistant de NGOLU. Je lis tes données en direct : factures impayées, dernières ventes, stock bas, meilleurs clients, situation d’un client. Je comprends les fautes de frappe et la dictée. Je peux aussi envoyer ou relancer une facture par e-mail, créer une vente simple ou un client, toujours après ta confirmation (tu peux répondre « oui » / « non »). Écris « aide » pour des exemples.",
  prompts: [
    "Quelles factures sont impayées ?",
    "Quels produits sont à réapprovisionner ?",
    "Quelles sont les dernières ventes ?",
    "Qui sont mes meilleurs clients ?",
    "Résume l’activité du mois",
    "Qui me doit le plus ?",
    "Relance tous les impayés",
    "Chiffre d’affaires ce mois",
  ],
  reco: [],
  footer: "Tes données NGOLU via l’API · rien n’est envoyé ni enregistré sans ta confirmation",
  respond: withLlmFallback((q) => responder.respond(q), { app: "crm", catalog: HELP, rewrite: async (b) => (await axios.post("ai-assist/rewrite", b)).data }),
  loadReco: () => responder.recommendations(),
};

export function AiAssistant({ config = CRM_AI }) {
  const navigate = useNavigate();
  // Navigation des boutons « Ouvrir l'écran … » via react-router (sous /crm, chemins /admin/…).
  const cfg = useMemo(() => ({ ...config, navigate: (to) => navigate(to) }), [config, navigate]);
  useEffect(() => {
    const unmount = mountAiWidget(cfg);
    return unmount;
  }, [cfg]);
  return null;
}

export default AiAssistant;
