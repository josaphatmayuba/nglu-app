// Modèles de contrat réservables à un bien (propertyId null = modèle général, tous biens).

const hasId = (v) => v !== null && v !== undefined && v !== "";

export function sameId(a, b) {
  return hasId(a) && hasId(b) && String(a) === String(b);
}

// Modèle réservé à un bien précis ?
export function isReservedTemplate(tpl) {
  return hasId(tpl?.propertyId);
}

// Un modèle est proposable pour un bail d'un bien donné s'il est général
// ou réservé à ce bien. Bien inconnu : seulement les modèles généraux.
export function templatesForProperty(templates, propertyId) {
  const list = Array.isArray(templates) ? templates : [];
  return list.filter((tpl) => !isReservedTemplate(tpl) || sameId(tpl.propertyId, propertyId));
}

// Modèle actif qui sera appliqué par défaut (même règle que le serveur) :
// l'actif réservé au bien pour le type, sinon l'actif général. null si inconnu.
export function defaultTemplateFor(templates, propertyId, type) {
  const list = (Array.isArray(templates) ? templates : []).filter((tpl) => tpl.isActive && (!type || tpl.type === type));
  return list.find((tpl) => isReservedTemplate(tpl) && sameId(tpl.propertyId, propertyId))
    || list.find((tpl) => !isReservedTemplate(tpl))
    || null;
}
