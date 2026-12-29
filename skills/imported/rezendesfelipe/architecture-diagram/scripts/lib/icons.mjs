// A closed map from a resource kind to a built-in draw.io Azure stencil (img/lib/azure2/...). Ported from
// plugins/azure-terraform-stacks/skills/azure-terraform-stacks/diagram/icons.json: every path below is a path of that map (a parity test
// fails when one is absent from it while that plugin is present). A kind that is not here has NO icon and is drawn as a labeled rounded
// box: a shape is never guessed (a wrong path renders blank). No external image URL, ever: the file works offline and sends nothing.
// Paths for virtual machines, disks, SQL, public IP and App Service are NOT here because the source map does not have them and this
// project has not verified them against draw.io; add them to the source map first, with their check, then here.
export const ICONS = Object.freeze(Object.assign(Object.create(null), {
  subscription: "img/lib/azure2/general/Subscriptions.svg",
  resourcegroup: "img/lib/azure2/general/Resource_Groups.svg",
  subnet: "img/lib/azure2/networking/Subnet.svg",
  "microsoft.network/virtualnetworks": "img/lib/azure2/networking/Virtual_Networks.svg",
  "microsoft.network/networksecuritygroups": "img/lib/azure2/networking/Network_Security_Groups.svg",
  "microsoft.network/privateendpoints": "img/lib/azure2/networking/Private_Endpoint.svg",
  "microsoft.network/privatednszones": "img/lib/azure2/networking/DNS_Zones.svg",
  "microsoft.network/azurefirewalls": "img/lib/azure2/networking/Firewalls.svg",
  "microsoft.containerservice/managedclusters": "img/lib/azure2/containers/Kubernetes_Services.svg",
  "microsoft.containerregistry/registries": "img/lib/azure2/containers/Container_Registries.svg",
  "microsoft.dbforpostgresql/flexibleservers": "img/lib/azure2/databases/Azure_Database_PostgreSQL_Server.svg",
  "microsoft.keyvault/vaults": "img/lib/azure2/security/Key_Vaults.svg",
  "microsoft.managedidentity/userassignedidentities": "img/lib/azure2/identity/Managed_Identities.svg",
  "microsoft.storage/storageaccounts": "img/lib/azure2/storage/Storage_Accounts.svg",
  "microsoft.compute/virtualmachinescalesets": "img/lib/azure2/compute/VM_Scale_Sets.svg",
}));

/** The stencil of a kind (compared in lower case), or null: the generator then draws a labeled box. */
export const iconFor = (kind) => { const k = String(kind ?? "").toLowerCase(); return Object.hasOwn(ICONS, k) ? ICONS[k] : null; };
export const ICON_PATHS = new Set(Object.values(ICONS));

/** The kinds whose path is not in `sourcePaths` (a Set of paths); the parity test expects none. */
export function missingFromSource(map, sourcePaths) {
  return Object.entries(map).filter(([, path]) => !sourcePaths.has(path)).map(([kind]) => kind);
}
