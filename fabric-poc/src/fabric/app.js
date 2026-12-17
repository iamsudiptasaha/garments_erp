import { ContactPurposeContacts } from '../miscellaneous/purpose-contacts.js';
import { contactsCommands } from '../miscellaneous/live.js';
import { AccessApp } from '../access/app.js';
import { FilesWorkspace } from '../files/app.js';
import {
  adminTabs,
  followWorkspaceLink,
  workspacePath,
  workspacePathPage,
} from '../access/workspace-routes.js';
import { OverviewTable } from './overview-table.js';
import { useGridSearch } from './grid-toolbar.js';
import {
  productionDocumentPath,
  productionDocumentRoutes,
  WorkspaceMenuToolbar,
  WorkspaceSidebar,
  useWorkspaceMenu,
} from '../access/navigation.js';
import { inventoryCommands, liveInventoryPage } from './inventory-live.js';
import { ItemQRLanding, ItemQRRouteGate } from '../production-task-board/item-qr.js';
import { ProductionItemEditor } from '../production-task-board/item-editor.js';
import {
  productionCommands,
  productionTasks,
  mergeProductionSnapshot,
} from '../production-task-board/live.js';
import { liveProductionPage } from '../production-task-board/live-contract.js';
import { PortalTaskBoard } from '../production-task-board/portal';
import { JobHistory } from '../production-task-board/job-history';
import { OverviewPanel } from '../overview/panel.js';
import { getAccessClient, createVerificationClient } from '../access/client.js';
import {
  liveFabricCommands,
  liveFabricPage,
  emptyLiveFabric,
  assertLiveIdentifiers,
  fabricRoot,
} from './live.js';
import { LabProgress } from '../colours/progress.js';
import { statusFor, versionsFor } from '../colours/domain.js';
import { LabEditor } from '../colours/editor.js';
import { WorkspaceGate, sessionAccessModel } from '../access/workspace-gate.js';
import { ItemEditor } from '../production/item-editor.js';
import { JobEditor } from '../production/editor.js';
import { ProductionOverview } from '../production/cards.js';
import { FirstcryPOValidator } from '../process-documents/firstcry.js';
import { TransferableMaterials } from '../inventory/transferable.js';
import { InventoryCard } from '../inventory/cards.js';
import { samplePurposeContacts } from '../miscellaneous/purpose-model.js';
import { miscellaneousOverview, contactOverviewColumns } from '../miscellaneous/catalog.js';
import {
  inventoryOverview,
  inventoryDocument,
  inventoryOverviewTarget,
} from './inventory-overview.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BillingCartons } from '../billing/cartons.js';
import { BillingReturns } from '../billing/returns.js';
import { BillingDispatch } from '../billing/dispatch.js';
import { BillingSummary } from '../billing/summary.js';
import { PackingLists } from '../billing/packing-lists.js';
import { BuyerPO } from '../billing/buyer-po.js';
import { BillingInvoices } from '../billing/invoices.js';
import { finishedGoodsPages } from '../finished-goods/pages.js';
import { FinishedGoods } from '../finished-goods/workspace.js';
import { pages } from './catalog.js';
import {
  initialFabric,
  validateFabric,
  fabricRows,
  fabricTotals,
  selectors,
  upgradeFabric,
} from './domain.js';
import { FabricSheet } from './sheet.js';
import {
  liveRecordNotice,
  RecordPageActions,
  RecordPageEmpty,
  RecordPageHeading,
  RecordPageStatus,
  WorkspaceConnectionBanner,
} from './record-page.js';
import { BillEditor } from './editor.js';
import { ProgramEditor } from './program-editor.js';
import { ProgramFabricPlanner } from './planner.js';
import { FabricPlanner } from './planner-workspace.js';
import './styles.css';
import { ProductionDocumentWorkspace } from '../production-documents/app.js';
import { adminPages, initialAccess, allowed, upgradeAccess } from '../admin/model.js';
import { AdminPanel } from '../admin/panel.js';
import { HRPanel } from '../hr/panel.js';
import { ContactEditor } from '../miscellaneous/contact-editor.js';
import { hrPages } from '../hr/model.js';
const h = React.createElement,
  STORE = 'garments-fabric-workspace-v1';
const fmt = (n) =>
  typeof n === 'number' ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n;
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (saved?.version === 1) {
      saved.data = upgradeFabric(saved.data);
      if (validateFabric(saved.data)) return saved;
    }
  } catch {
    /* Invalid or unavailable storage uses the sample workspace. */
  }
  return { version: 1, data: initialFabric(), preferences: {} };
}
const pageFromHash = () => {
  const key = location.hash.slice(1);
  if (['fabricOverview', 'fabricPlanner'].includes(key)) return key;
  if (key === 'adminUsers') return 'employees';
  return Object.hasOwn(pages, key) || Object.hasOwn(adminPages, key) || Object.hasOwn(hrPages, key)
    ? key
    : 'home';
};
function loadAccess() {
  try {
    const value = JSON.parse(localStorage.getItem('garments-access-preview-v1') || 'null');
    if (
      [1, 2].includes(value?.version) &&
      Array.isArray(value.roles) &&
      Array.isArray(value.users) &&
      Array.isArray(value.audit)
    )
      return upgradeAccess(value);
  } catch {
    /* Preview defaults remain available if storage is unavailable. */
  }
  return initialAccess();
}
const finishedGoodsPreviewPages = {
  sizes: 'stock',
  variations: 'sellable-summary',
  valuation: 'valuation',
  receipt: 'produced',
  adjustment: 'adjust',
  products: 'products',
  prices: 'prices',
  priceTypes: 'price-types',
};

const billingPages = {
  billingBuyerPO: BuyerPO,
  billingInvoices: BillingInvoices,
  billingPacking: PackingLists,
  billingDispatch: BillingDispatch,
  billingSummary: BillingSummary,
  billingCartons: BillingCartons,
  billingReturns: BillingReturns,
};

function workspaceRoute() {
  const params = new URLSearchParams(location.search);
  const finishedGoods = params.get('finishedGoods');
  const documentPage = location.pathname === productionDocumentPath;
  return {
    page: documentPage
      ? location.hash === '#worker-bills'
        ? 'jobWorkerBills'
        : 'productionChallans'
      : workspacePathPage(location) || pageFromHash(),
    finishedGoodsPage: Object.hasOwn(finishedGoodsPages, finishedGoods) ? finishedGoods : 'sizes',
    floor: location.pathname === '/fabric.html' && params.get('floor') === '1',
    task: params.get('task'),
    itemQr: params.get('qrItem'),
    plannerProgram: params.get('plannerProgram'),
    contactPurpose: params.get('contactPurpose'),
    contactRecord: params.get('contactRecord'),
  };
}

// Overview columns use the existing worksheet projections and record editor IDs.
const labOverviewVisibility = { brand: false, dyer: false };
const recordOverviewColumns = {
  colours: ['name', 'pantone', 'mappings'],
  colourMappings: ['name', 'pantone', 'brand'],
  labDips: ['name', 'pantone', 'edition', 'version', 'status', 'brand', 'dyer'],
  yarnTypes: ['name', 'count', 'uses'],
  fabricTypes: ['name', 'series', 'knitting', 'programs'],
  suppliers: ['name', 'kind', 'purpose', 'orders'],
  dyed: ['batch', 'name', 'color', 'bill', 'quantity', 'price', 'wastage'],
  yarnLeft: ['bill', 'name', 'supplier', 'quantity', 'consumed', 'left'],
  greige: ['bill', 'name', 'supplier', 'dyers', 'quantity', 'left'],
  batches: ['batch', 'name', 'color', 'bill', 'quantity'],
  productionStatuses: ['name'],
  productionStageTypes: ['name'],
  productionPartTypes: ['name'],
  productionSizes: ['name', 'order'],
  productionProductTypes: ['name', 'gender'],
  productionDesigns: ['name'],
  productionFlags: ['name'],
  productionGenders: ['name'],
  brands: ['name', 'contact', 'purpose'],
  productionStages: ['name', 'abbr', 'order', 'type', 'track'],
  productionWorkers: ['name', 'contact', 'purpose', 'jobs'],
  billingTransporters: ['name', 'purpose'],
  productionItems: ['name', 'brand', 'product', 'season', 'batch_number'],
};

const fabricDocumentOverview = {
  orders: ['bill', 'supplier', 'quantity', 'received', 'left', 'lineCount'],
  yarn: ['bill', 'date', 'supplier', 'source', 'quantity', 'lineCount'],
  knitting: ['bill', 'date', 'supplier', 'source', 'quantity', 'lineCount'],
  programs: ['bill', 'date', 'supplier', 'color', 'quantity', 'lineCount'],
  dyeBills: ['bill', 'date', 'supplier', 'quantity', 'verified', 'lineCount'],
};

const fabricOverviewTargets = {
  orders: { supplier: 'suppliers' },
  yarn: { supplier: 'suppliers', source: 'orders' },
  knitting: { supplier: 'suppliers', source: 'yarn' },
  programs: { supplier: 'suppliers', color: 'colours' },
  dyeBills: { supplier: 'suppliers' },
  dyed: { bill: 'dyeBills', color: 'colours' },
  yarnLeft: { bill: 'yarn', name: 'yarnTypes', supplier: 'suppliers' },
  greige: { bill: 'knitting', supplier: 'suppliers', dyers: 'suppliers' },
  batches: { bill: 'dyeBills', color: 'colours' },
};

const fabricOverviewLabels = {
  color: 'Colour',
  pantone: 'Pantone',
  lineCount: 'Line items',
};

const fabricDocumentTotals = new Set(['quantity', 'received', 'left']);
function fabricDocumentSummary({ id, rows }, columns) {
  const record = {
    ...rows[0],
    id,
    rows,
    lineCount: rows.filter((row) => !row.emptyDocument).length,
  };
  for (const key of columns) {
    if (fabricDocumentTotals.has(key)) {
      record[key] = rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);
    } else if (['supplier', 'source', 'color'].includes(key)) {
      record[key] = [...new Set(rows.map((row) => row[key] || '—'))].join(', ');
    }
  }
  return record;
}

const recordOverviewLinks = {
  colourMappings: { pantone: ['color_map_id', 'colours'], brand: ['brand_list_id', 'brands'] },
  labDips: { pantone: ['color_map_by_brand_id', 'colourMappings'], dyer: ['dyer_id', 'suppliers'] },
  suppliers: { purpose: ['contact_purpose_id', 'contactCategories'] },
  productionProductTypes: { gender: ['gender_id', 'productionGenders'] },
  brands: {
    contact: ['contacts_id', 'materialContacts'],
    purpose: ['contact_purpose_id', 'contactCategories'],
  },
  productionStages: { type: ['stage_type_id', 'productionStageTypes'] },
  productionWorkers: {
    contact: ['contacts_id', 'materialContacts'],
    purpose: ['contact_purpose_id', 'contactCategories'],
  },
  productionItems: {
    brand: ['brand_id', 'brands'],
    product: ['product_type_list_id', 'productionProductTypes'],
  },
};

function isManagementPage(page, live) {
  return live && (workspacePath(page) || page === 'firstcryPOValidator');
}

function App({ live, refreshWorkspaceAccess }) {
  const [billingInvoice, setBillingInvoice] = useState(null);
  const [billingPO, setBillingPO] = useState(null);
  const [billingTransport, setBillingTransport] = useState(null);
  const [billingFormalPO, setBillingFormalPO] = useState(null);
  const [
    { page, finishedGoodsPage, floor, task, itemQr, plannerProgram, contactPurpose, contactRecord },
    setRoute,
  ] = useState(workspaceRoute);
  const [workspaceDataStarted, setWorkspaceDataStarted] = useState(
    () => !isManagementPage(page, live),
  );
  const routeHref = useRef(location.href);
  const currentRoutePage = useRef(page);
  currentRoutePage.current = page;
  const [sidebarOpen, setSidebarOpen] = useWorkspaceMenu();
  const [access, setAccess] = useState(() => (live ? sessionAccessModel(live) : loadAccess())),
    [actor, setActor] = useState(live?.actor || 'owner');
  useEffect(() => {
    if (live) {
      setAccess(sessionAccessModel(live));
      setActor(live.actor);
    }
  }, [live]);
  const productionDocumentChanges = useMemo(() => new EventTarget(), [live?.actor]);
  const can = (action, key = page) =>
    !(key === 'productionDesigns' && action !== 'view') &&
    allowed(
      access,
      actor,
      ['productionTaskBoard', 'productionUpdateTaskStatus'].includes(key) ? 'productionJobs' : key,
      action,
    );
  const plannerView = Boolean(live && can('view', 'productionItems') && can('view', 'programs'));
  function openProgramPlanner(id) {
    const url = new URL(location.href);
    url.searchParams.set('plannerProgram', id);
    url.hash = 'fabricPlanner';
    navigate('fabricPlanner', undefined, url.pathname + url.search + url.hash);
  }
  function saveAccess(next) {
    try {
      localStorage.setItem('garments-access-preview-v1', JSON.stringify(next));
    } catch {
      setNotice('Access preview could not be persisted. Changes last only in this tab.');
    }
    setAccess(next);
  }
  const [state, setState] = useState(() =>
      live
        ? {
            version: 1,
            data: { ...emptyLiveFabric(initialFabric()), _live: true },
            preferences: {},
          }
        : load(),
    ),
    [view, setView] = useState('overview'),
    [query, setQuery] = useState(''),
    [selected, setSelected] = useState(null),
    [labProgressId, setLabProgressId] = useState(null),
    [labSelections, setLabSelections] = useState({}),
    [editor, setEditor] = useState(null),
    [notice, setNotice] = useState('Local workspace · sample data · no live database writes');
  function syncRoute() {
    if (routeHref.current === location.href) return;
    const previousURL = new URL(routeHref.current);
    routeHref.current = location.href;
    const next = workspaceRoute();
    setRoute(next);
    // Record navigation inside the Board must leave its mounted presentation intact.
    if (next.page === currentRoutePage.current && next.page === 'productionTaskBoard') return;
    if (!isManagementPage(next.page, live)) setWorkspaceDataStarted(true);
    if (
      next.page === 'contactCategories' &&
      previousURL.pathname === location.pathname &&
      previousURL.hash === location.hash
    ) {
      setEditor(null);
      return;
    }
    setQuery('');
    setSelected(null);
    setView('overview');
    setLabProgressId(null);
    setLabSelections({});
    setEditor(null);
  }
  useEffect(() => {
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);
  useEffect(() => {
    const titles = {
      jobWorkerBills: 'Worker bills',
      productionChallans: 'Production Challans',
      files: 'Files · Garment workspace',
      'files-admin': 'Bucket settings · Garment workspace',
      contactCategories: contactPurpose
        ? 'Linked Records · Contact Purpose'
        : 'Contact Purpose · Garment workspace',
      materialContacts: 'Contacts · Garment workspace',
    };
    document.title =
      live && Object.hasOwn(adminTabs, page)
        ? 'User management · Garment workspace'
        : titles[page] || 'Fabric · Garment workspace';
  }, [page, !!live, contactPurpose]);
  const [liveReady, setLiveReady] = useState(!live),
    [liveError, setLiveError] = useState(''),
    [productionError, setProductionError] = useState(''),
    [inventoryError, setInventoryError] = useState(''),
    [contactsError, setContactsError] = useState(''),
    [contactPurposeError, setContactPurposeError] = useState(''),
    [accountTypesError, setAccountTypesError] = useState('');
  const commands = useMemo(
    () => (live ? liveFabricCommands(getAccessClient(), createVerificationClient) : null),
    [Boolean(live)],
  );
  const production = useMemo(
    () =>
      live
        ? productionCommands(getAccessClient(), {
            itemId: itemQr,
            productionId: floor ? task : null,
          })
        : null,
    [Boolean(live), itemQr, floor, task],
  );
  const inventory = useMemo(
    () => (live ? inventoryCommands(getAccessClient()) : null),
    [Boolean(live)],
  );
  const contacts = useMemo(
    () => (live ? contactsCommands(getAccessClient()) : null),
    [Boolean(live)],
  );
  const connectedPage = (key) =>
    key === 'materialContacts' ||
    key === 'contactCategories' ||
    key === 'bankAccountTypes' ||
    liveFabricPage(key) ||
    liveProductionPage(key) ||
    liveInventoryPage(key);
  const allowedModule = (check) =>
    live &&
    (live.administrator ||
      Object.entries(live.permissions || {}).some(([key, p]) => check(key) && p.view));
  const [productionPaging, setProductionPaging] = useState(false);
  const [pendingProduction, setPendingProduction] = useState([]);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState('');
  async function recoverProduction(request, retry = false) {
    setRecoveryBusy(true);
    try {
      const result = await production.reconcile(request, retry);
      if (result.status === 'committed') {
        await applyProduction(result.response, 'Submitted Production transaction was committed.');
        setPendingProduction(await production.outstanding());
        setRecoveryNotice(
          'Transaction committed. Close the old review and inspect the saved record before making another change.',
        );
      } else
        setRecoveryNotice(
          'No committed receipt is visible yet. The original request may still be running. Retry submitted request reuses exactly the original identity and values.',
        );
    } catch (error) {
      setRecoveryNotice(error.message);
    } finally {
      setRecoveryBusy(false);
    }
  }
  useEffect(() => {
    if (production)
      void (async () => {
        const pending = await production.outstanding();
        const unresolved = [];
        for (const request of pending) {
          try {
            if ((await production.reconcile(request)).status !== 'committed')
              unresolved.push(request);
          } catch {
            unresolved.push(request);
          }
        }
        setPendingProduction(unresolved);
      })();
  }, [production]);
  const productionQuery = useRef({});
  const productionRead = useRef(0);
  const loadedProductionRoute = useRef('');
  async function loadProductionEntry() {
    const route = `${page}:${floor ? task : ''}`;
    if (loadedProductionRoute.current !== route) {
      loadedProductionRoute.current = route;
      productionQuery.current = {};
    }
    return production.page(productionQuery.current);
  }
  async function loadProductionPage(next) {
    const generation = ++productionRead.current;
    setProductionPaging(true);
    productionQuery.current = next;
    try {
      const snapshot = await production.page(next);
      if (generation === productionRead.current) {
        await applyProduction(snapshot, 'Production page refreshed');
        setProductionError('');
        return snapshot;
      }
    } catch (error) {
      if (generation === productionRead.current) setProductionError(error.message);
    } finally {
      if (generation === productionRead.current) setProductionPaging(false);
    }
  }
  const remoteProduction = live && !itemQr && dataPage();
  function dataPage() {
    return ['productionTaskBoard', 'productionUpdateTaskStatus'].includes(page);
  }
  const fabricReferencePage = live && ['colours', 'yarnTypes', 'fabricTypes'].includes(page);
  const setupPage = live && liveProductionPage(page) && !dataPage();
  const referencePage = fabricReferencePage || setupPage;
  const referenceMetadata = state.data[setupPage ? '_setup_page' : '_reference_page'];
  const referenceQuery = useRef({});
  const referenceRead = useRef(0);
  const [referenceBusy, setReferenceBusy] = useState(false);
  async function loadReferencePage(next) {
    const generation = ++referenceRead.current;
    referenceQuery.current = next;
    setReferenceBusy(true);
    setSelected(null);
    try {
      const snapshot = await (setupPage
        ? production.setup({
            p_screen: page,
            p_search: next.p_search || '',
            p_offset: next.p_offset || 0,
          })
        : commands.page({ p_screen: page, ...next }));
      if (generation === referenceRead.current) {
        setState((previous) => ({ ...previous, data: { ...previous.data, ...snapshot } }));
        setLiveError('');
      }
    } catch (error) {
      if (generation === referenceRead.current) setLiveError(error.message);
    } finally {
      if (generation === referenceRead.current) setReferenceBusy(false);
    }
  }
  async function loadLive() {
    if (itemQr) {
      try {
        const snapshot = await production.load();
        setProductionError('');
        return snapshot;
      } catch (error) {
        setProductionError(error.message);
        throw error;
      }
    }
    const [
      fabricResult,
      productionResult,
      inventoryResult,
      contactsResult,
      purposeResult,
      accountTypesResult,
    ] = await Promise.allSettled([
      allowedModule(liveFabricPage) &&
      (liveFabricPage(page) || ['home', 'fabricOverview'].includes(page))
        ? referencePage
          ? commands.page({ p_screen: page })
          : commands.load()
        : {},
      liveProductionPage(page) &&
      (allowedModule(liveProductionPage) || can('view', 'productionJobs'))
        ? setupPage
          ? production.setup({ p_screen: page })
          : loadProductionEntry()
        : {},
      allowedModule(liveInventoryPage) && liveInventoryPage(page) ? inventory.load() : {},
      can('view', 'materialContacts') && page === 'materialContacts' ? contacts.load() : {},
      can('view', 'contactCategories') && page === 'contactCategories'
        ? contacts.loadPurposes()
        : null,
      can('view', 'bankAccountTypes') && page === 'bankAccountTypes'
        ? contacts.loadAccountTypes()
        : null,
    ]);
    setLiveError(fabricResult.status === 'rejected' ? fabricResult.reason.message : '');
    setContactsError(contactsResult.status === 'rejected' ? contactsResult.reason.message : '');
    setContactPurposeError(purposeResult.status === 'rejected' ? purposeResult.reason.message : '');
    setAccountTypesError(
      accountTypesResult.status === 'rejected' ? accountTypesResult.reason.message : '',
    );
    const accountTypes =
      accountTypesResult.status === 'fulfilled' ? accountTypesResult.value : null;
    const contactData = contactsResult.status === 'fulfilled' ? contactsResult.value : {};
    setProductionError(
      productionResult.status === 'rejected' ? productionResult.reason.message : '',
    );
    const fabric = fabricResult.status === 'fulfilled' ? fabricResult.value : {};
    const workspace = productionResult.status === 'fulfilled' ? productionResult.value : {};
    setInventoryError(inventoryResult.status === 'rejected' ? inventoryResult.reason.message : '');
    const stock = inventoryResult.status === 'fulfilled' ? inventoryResult.value : {};
    const base = mergeProductionSnapshot(fabric, workspace);
    const employees = new Map((base.employee || []).map((row) => [row.id, row]));
    for (const row of stock.employee || [])
      employees.set(row.id, { ...employees.get(row.id), ...row });
    return {
      ...mergeProductionSnapshot(base, { ...stock, employee: [...employees.values()] }),
      ...contactData,
      ...(accountTypes ? { bank_account_type: accountTypes } : {}),
      contactPurposeRows: purposeResult.status === 'fulfilled' ? purposeResult.value : null,
    };
  }
  async function applyProduction(
    snapshot,
    message = 'Saved to Supabase · Production records refreshed',
  ) {
    setState((previous) => ({
      ...previous,
      data: mergeProductionSnapshot(previous.data, snapshot),
    }));
    setNotice(message);
    productionDocumentChanges.dispatchEvent(new Event('changed'));
  }
  async function commitProduction(before, after) {
    let snapshot = state.data;
    const currentQuery = productionQuery.current;
    let refreshPage = !!(
      currentQuery.p_search ||
      currentQuery.p_filters?.length ||
      currentQuery.p_sort?.length
    );
    try {
      for (const task of after) {
        const old = before.find((r) => r.id === task.id);
        if (old && JSON.stringify(old) !== JSON.stringify(task)) {
          if (
            old.status !== task.status ||
            old.stage !== task.stage ||
            old.handovers?.length !== task.handovers?.length
          )
            refreshPage = true;
          const expected = state.data.production_records.find(
            (r) => r.production.id === task.productionId,
          )?.revision;
          const current = snapshot.production_records.find(
            (r) => r.production.id === task.productionId,
          )?.revision;
          if (expected !== current)
            throw Error('A selected task changed. Reload and review it before saving.');
          snapshot = await production.saveTask(snapshot, old, task);
        }
      }
      await applyProduction(snapshot);
      if (remoteProduction && refreshPage)
        snapshot = (await loadProductionPage(productionQuery.current)) || snapshot;
      return productionTasks(snapshot);
    } catch (error) {
      if (error.requestId) {
        setPendingProduction(await production.outstanding());
        throw error;
      }
      // Reload canonical rows after a failed or partially completed bulk operation.
      try {
        await applyProduction(
          await production.load(),
          'Records reloaded. Review the save error before trying again.',
        );
      } catch {
        error.requireReload = true;
      }
      throw error;
    }
  }
  const liveRead = useRef(0);
  const liveRoute = useRef('');
  async function refreshLive() {
    const generation = ++liveRead.current;
    const currentRoute = `${page}:${itemQr || ''}:${floor ? task : ''}`;
    if (liveRoute.current !== currentRoute) setLiveReady(false);
    liveRoute.current = currentRoute;
    setLiveError('');
    if (
      live &&
      !itemQr &&
      !live.administrator &&
      !Object.entries(live.permissions || {}).some(
        ([key, p]) => (connectedPage(key) || key === 'productionJobs') && p.view,
      )
    ) {
      setLiveReady(true);
      setNotice('No data sections assigned yet');
      return;
    }
    try {
      const snapshot = assertLiveIdentifiers(await loadLive());
      if (generation !== liveRead.current) return;
      setState((previous) => ({
        ...previous,
        data: {
          ...emptyLiveFabric(initialFabric()),
          ...snapshot,
          _live: true,
          dyed_bill_verifiers: snapshot.dyed_bill_verifiers || state.data.dyed_bill_verifiers || [],
        },
      }));
      setLiveReady(true);
      setNotice(liveRecordNotice);
    } catch (e) {
      if (generation !== liveRead.current) return;
      setLiveReady(false);
      setLiveError(e.message);
    }
  }
  useEffect(() => {
    productionRead.current++;
    referenceRead.current++;
    referenceQuery.current = {};
    setProductionPaging(false);
    setReferenceBusy(false);
    if (commands && workspaceDataStarted) void refreshLive();
  }, [commands, production, live, workspaceDataStarted, page]);
  const data = useMemo(
    () => ({
      ...state.data,
      contact_purpose: (state.data.contactPurposeRows ?? state.data.contact_purpose).map((row) =>
        live
          ? row
          : {
              ...row,
              uses: new Set(
                samplePurposeContacts(
                  {
                    ...state.data,
                    employee: import.meta.env.VITE_PR99_PREVIEW === '1' ? state.data.employee : [],
                  },
                  row.id,
                  can,
                ).map((link) => link.source_table + ':' + link.source_id),
              ).size,
            },
      ),
      employee: live
        ? state.data.employee
        : import.meta.env.VITE_PR99_PREVIEW === '1'
          ? state.data.employee
          : access.users.map(({ id, name, employeeCode }) => ({ id, name, employeeCode })),
    }),
    [state.data, access, actor],
  );
  const itemRouteId = new URLSearchParams(location.search).get('item');
  async function loadItemEditor(id) {
    const choices = await production.itemChoices();
    const record = id ? await production.item(id) : {};
    const snapshot = { ...choices, ...record, _record: true };
    await applyProduction(snapshot, 'Item editor loaded');
    return mergeProductionSnapshot(state.data, snapshot);
  }
  useEffect(() => {
    if (page !== 'productionTaskBoard' || !liveReady) return;
    if (!itemRouteId) {
      setEditor((previous) => (previous?.fromBoard ? null : previous));
      return;
    }
    if (live && can('view', 'productionItems')) {
      let active = true;
      void loadItemEditor(itemRouteId)
        .then((editorData) => {
          if (!active) return;
          setEditor({
            page: 'productionItems',
            id: itemRouteId,
            fromBoard: true,
            data: editorData,
            readOnly: !can('edit', 'productionItems'),
          });
        })
        .catch((error) => {
          if (active) setNotice(error.message);
        });
      return () => {
        active = false;
      };
    }
    if (!can('view', 'productionItems') || !data.item.some((row) => row.id === itemRouteId)) {
      setNotice('Your role cannot view this Item, or it is no longer available.');
      setEditor(null);
      return;
    }
    setEditor({
      page: 'productionItems',
      id: itemRouteId,
      fromBoard: true,
      readOnly: !can('edit', 'productionItems'),
    });
  }, [itemRouteId, page, liveReady, access, actor]);
  async function openBoardItem(id) {
    if (!can('view', 'productionItems')) return;
    const url = new URL(location.href);
    url.searchParams.set('item', id);
    history.pushState({ boardItem: true }, '', url);
    syncRoute();
  }
  function closeEditor() {
    if (editor?.fromBoard) {
      if (history.state?.boardItem) {
        history.back();
        return;
      }
      const url = new URL(location.href);
      url.searchParams.delete('item');
      history.replaceState(null, '', url);
      syncRoute();
    }
    if (contactPurpose && contactRecord) {
      const url = new URL(location.href);
      url.searchParams.delete('contactRecord');
      history.replaceState(null, '', url);
      syncRoute();
    }
    setEditor(null);
  }
  const spec = pages[page],
    preferences = state.preferences[page] || {},
    totals = useMemo(() => fabricTotals(data), [data]);
  const sheetQuery = useGridSearch(query);
  const documentOverviewColumns = fabricDocumentOverview[page];
  const inventoryColumns = inventoryOverview[page];
  const miscellaneousColumns = miscellaneousOverview[page];
  const overviewColumns =
    view === 'overview'
      ? (miscellaneousColumns?.columns ??
        inventoryColumns?.columns ??
        documentOverviewColumns ??
        recordOverviewColumns[page])
      : undefined;
  const recordQuery = view === 'sheet' ? sheetQuery : overviewColumns ? '' : query;
  const searchPlaceholder =
    page === 'productionJobs'
      ? 'Scan QR / enter item style code…'
      : page === 'batches'
        ? 'Find a batch, fabric or bill…'
        : 'Search ' + spec?.title.toLowerCase() + '…';
  useEffect(() => {
    if (referencePage && view === 'sheet')
      void loadReferencePage({ p_search: sheetQuery, p_offset: 0 });
  }, [referencePage, view, sheetQuery, page]);
  const referenceQueryHandler = React.useCallback(
    (next) => {
      const args = {
        p_search: next.search,
        p_filters: next.filters,
        p_sort: next.sorting,
        p_offset: 0,
      };
      if (JSON.stringify(args) !== JSON.stringify(referenceQuery.current))
        void loadReferencePage(args);
    },
    [page, commands],
  );
  const records = useMemo(
    () =>
      spec
        ? fabricRows(data, page).filter((r) =>
            Object.values(r).some((v) =>
              String(v ?? '')
                .toLowerCase()
                .includes(recordQuery.toLowerCase()),
            ),
          )
        : [],
    [data, page, spec, recordQuery],
  );
  function save(next) {
    if (live) {
      setState(next);
      return true;
    }
    try {
      localStorage.setItem(STORE, JSON.stringify(next));
      setState(next);
      return true;
    } catch {
      setState(next);
      setNotice('Browser storage is unavailable. Changes will last only in this tab.');
      return false;
    }
  }
  function navigate(key, finishedGoods, floorUrl) {
    window.dispatchEvent(new Event('erp-navigation'));
    if (window.matchMedia('(max-width:700px)').matches) setSidebarOpen(false);
    const path = live && workspacePath(key);
    if (path || Object.hasOwn(productionDocumentRoutes, key) || floorUrl) {
      const url =
        floorUrl || path || productionDocumentPath + '#' + productionDocumentRoutes[key][1];
      if (location.pathname + location.search + location.hash !== url)
        history.pushState(null, '', url);
    } else {
      const url = new URL(location.href);
      if (url.pathname !== '/fabric.html') {
        url.pathname = '/fabric.html';
        url.search = live ? '?live=1' : '';
      }
      url.searchParams.delete('qrItem');
      url.searchParams.delete('floor');
      url.searchParams.delete('task');
      url.searchParams.delete('plannerProgram');
      url.searchParams.delete('contactPurpose');
      url.searchParams.delete('contactRecord');
      if (finishedGoods) url.searchParams.set('finishedGoods', finishedGoods);
      url.hash = key === 'home' ? '' : key;
      if (url.href !== location.href) history.pushState(null, '', url);
    }
    syncRoute();
    setNotice(live ? liveRecordNotice : 'Local workspace · sample data · no live database writes');
  }
  async function edit(id) {
    if (live && (!liveReady || !connectedPage(page))) return;
    if (
      live &&
      page === 'materialReceipts' &&
      data.raw_material_check_in?.some(
        (receipt) => receipt.id === id && receipt.automatic_dyed_receipt,
      )
    ) {
      setNotice('This stock receipt is maintained by its verified dyed fabric bill.');
      return;
    }
    if (
      !can(
        id && ['materialContacts', 'productionItems'].includes(page)
          ? 'view'
          : id
            ? 'edit'
            : 'create',
      )
    ) {
      setNotice('Your role does not allow this action.');
      return;
    }
    if (fabricReferencePage && id) {
      try {
        const snapshot = await commands.record(page, id);
        setState((previous) => ({
          ...previous,
          data: mergeProductionSnapshot(previous.data, snapshot),
        }));
      } catch (error) {
        setNotice(error.message);
        return;
      }
    }
    let editorData;
    if (live && page === 'productionItems') {
      try {
        editorData = await loadItemEditor(id);
      } catch (error) {
        setNotice(error.message);
        return;
      }
    }
    setEditor({
      page,
      id,
      data: editorData,
      readOnly: page === 'productionItems' && !can('edit'),
      accountType:
        page === 'bankAccountTypes'
          ? data.bank_account_type.find((row) => row.id === id)
          : undefined,
    });
  }
  function recordPath(target, parameter, id) {
    const url = new URL('/fabric.html', location.origin);
    if (live) url.searchParams.set('live', '1');
    url.searchParams.set(parameter, id);
    url.hash = target;
    return url.pathname + url.search + url.hash;
  }
  function followRecord(event, path) {
    followWorkspaceLink(event, () => {
      history.pushState(null, '', path);
      syncRoute();
    });
  }
  useEffect(() => {
    if (
      (page === 'materialContacts' || (page === 'contactCategories' && contactPurpose)) &&
      contactRecord &&
      liveReady &&
      can('view', 'materialContacts')
    ) {
      if (data.contacts.some(({ id }) => id === contactRecord))
        setEditor({ page: 'materialContacts', id: contactRecord });
      else if (live) {
        let active = true;
        void contacts.load().then(
          (snapshot) => {
            if (!snapshot.contacts?.some(({ id }) => id === contactRecord)) {
              if (active) setNotice('This Contact is no longer available.');
              return;
            }
            if (active)
              setState((previous) => ({
                ...previous,
                data: { ...previous.data, ...snapshot },
              }));
          },
          (error) => {
            if (active) setNotice(error.message);
          },
        );
        return () => {
          active = false;
        };
      }
    }
  }, [page, contactPurpose, contactRecord, liveReady, data.contacts]);
  async function reloadContacts() {
    const snapshot = await contacts.load();
    setState((previous) => ({ ...previous, data: { ...previous.data, ...snapshot } }));
  }
  async function reloadAccountTypes() {
    const bank_account_type = await contacts.loadAccountTypes();
    setState((previous) => ({
      ...previous,
      data: { ...previous.data, bank_account_type },
    }));
  }
  async function saveAccountType(row) {
    if (!can(row.id ? 'edit' : 'create', 'bankAccountTypes'))
      throw Error('Your role no longer allows this change.');
    const saved = await contacts.saveAccountType(row.id, row);
    setState((previous) => ({
      ...previous,
      data: {
        ...previous.data,
        bank_account_type: previous.data.bank_account_type.some(({ id }) => id === saved.id)
          ? previous.data.bank_account_type.map((entry) => (entry.id === saved.id ? saved : entry))
          : [...previous.data.bank_account_type, saved],
      },
    }));
    setSelected(null);
    setNotice('Bank account type saved to Supabase');
    return saved.id;
  }
  async function saveLiveContact(document) {
    const { savedBankIds, ...snapshot } = await contacts.save(document);
    setState((previous) => ({ ...previous, data: { ...previous.data, ...snapshot } }));
    setSelected(null);
    setNotice('Saved to Supabase · Contacts records refreshed');
    return savedBankIds;
  }
  async function saveData(next, verification) {
    if (!can(editor?.id ? 'edit' : 'create', editor?.page))
      throw Error('Your role no longer allows this change.');
    if (!live && editor.page === 'dyeBills') {
      if (!verification?.employee || !verification.password)
        throw Error('Select an employee and enter their password.');
      const root = fabricRoot('dyeBills', state.data, next, editor);
      next.dyed_fabric_bill.find((b) => b.id === root.id).verified_by_employee_id =
        verification.employee;
    }
    if (live) {
      if (!liveReady) throw Error('Wait for live data to load.');
      if (editor.page === 'bankAccountTypes') {
        const draft = next.bank_account_type.find((entry) =>
          editor.id
            ? entry.id === editor.id
            : !data.bank_account_type.some(({ id }) => id === entry.id),
        );
        if (!draft) throw Error('Cannot identify the account type being saved.');
        const before = editor.accountType;
        return saveAccountType({ ...before, name: draft.name });
      }
      if (editor.page === 'contactCategories') {
        const original = data.contact_purpose;
        const draft = next.contact_purpose.find((entry) =>
          editor.id ? entry.id === editor.id : !original.some(({ id }) => id === entry.id),
        );
        const saved = await contacts.savePurpose(editor.id, draft);
        setState((previous) => ({
          ...previous,
          data: {
            ...previous.data,
            contactPurposeRows: editor.id
              ? previous.data.contactPurposeRows.map((row) =>
                  row.id === saved.id ? { ...row, ...saved } : row,
                )
              : [...previous.data.contactPurposeRows, { ...saved, uses: 0 }],
          },
        }));
        setSelected(null);
        setNotice('Contact Purpose saved to Supabase');
        return saved.id;
      }
      if (liveProductionPage(editor.page)) {
        const { _saved_id, ...snapshot } = await production.saveSetup({
          resource: editor.page,
          before: editor.data || state.data,
          after: next,
          id: editor.id,
        });
        await applyProduction(snapshot);
        if (setupPage) await loadReferencePage(referenceQuery.current);
        else if (remoteProduction) await loadProductionPage(productionQuery.current);
        setSelected(null);
        return _saved_id ?? editor.id;
      }
      if (liveInventoryPage(editor.page)) {
        const table = pages[editor.page].entity;
        const { row, lines } = await inventory.save({
          resource: editor.page,
          table,
          before: state.data,
          after: next,
          id: editor.id,
        });
        setState((previous) => {
          const rows = previous.data[table];
          return {
            ...previous,
            data: {
              ...previous.data,
              ...(lines
                ? {
                    raw_material_purchase_order_item: previous.data.raw_material_purchase_order_item
                      .filter((entry) => entry.raw_material_purchase_order_id !== row.id)
                      .concat(lines),
                  }
                : {}),
              [table]: rows.some((entry) => entry.id === row.id)
                ? rows.map((entry) => (entry.id === row.id ? row : entry))
                : [...rows, row],
            },
          };
        });
        const stock = await inventory.load();
        setState((previous) => ({ ...previous, data: { ...previous.data, ...stock } }));
        setNotice('Inventory transaction saved to Supabase');
        setSelected(null);
        return row.id;
      }
      const resource = editor.page,
        root = fabricRoot(resource, state.data, next, editor),
        action = root.before ? 'edit' : 'create';
      const { _saved_id, ...snapshot } = assertLiveIdentifiers(
        await commands.save({
          resource,
          root,
          action,
          before: state.data,
          after: next,
          verification,
        }),
      );
      setState((previous) => ({
        ...previous,
        data: {
          ...mergeProductionSnapshot(previous.data, snapshot),
          dyed_bill_verifiers: snapshot.dyed_bill_verifiers || state.data.dyed_bill_verifiers || [],
        },
      }));
      if (referencePage) await loadReferencePage(referenceQuery.current);
      setNotice('Saved to Supabase · linked records refreshed');
      setSelected(null);
      if (resource === 'labDips') {
        const version = next.lab_dip_version
          .filter((row) => row.lab_dip_id === root.id)
          .reduce((latest, row) => (!latest || row.version > latest.version ? row : latest), null);
        return snapshot.lab_dip_version.find(
          (row) => row.lab_dip_id === (_saved_id ?? root.id) && row.version === version?.version,
        )?.id;
      }
      return _saved_id ?? editor.id;
    } else if (save({ ...state, data: next }))
      setNotice(
        spec.master
          ? 'Details saved locally. Linked names and choices updated.'
          : 'Complete document saved locally. Linked balances and traceability updated.',
      );
    setSelected(null);
  }

  const groups = useMemo(() => {
    if (!spec) return [];
    const result = new Map();
    records.forEach((row) => {
      const key = spec.readonly || page === 'suppliers' ? row.id : row.documentId;
      const g = result.get(key) || {
        id: key,
        rows: [],
        title: row.bill || row.name,
        supplier: row.supplier,
      };
      g.rows.push(row);
      result.set(key, g);
    });
    return [...result.values()];
  }, [spec, records, page]);
  function reportDetails(row) {
    if (page === 'batches')
      return h(
        'details',
        { className: 'overview-line-details' },
        h('summary', null, 'See batch journey'),
        h(
          'div',
          { className: 'batch-journey' },
          [
            ['Yarn', row.yarnBill, row.yarn, 'yarn'],
            ['Knitting', row.knitBill, row.knitter, 'knitting'],
            ['Dyeing', row.program, row.supplier, 'programs'],
            ['Received', row.bill, fmt(row.quantity) + ' kg', 'dyeBills'],
          ].map(([label, title, detail, target], i) =>
            h(
              'div',
              { className: 'journey-step', key: label },
              h('span', null, `0${i + 1} · ${label}`),
              h('strong', null, overviewLink(title, target)),
              h('small', null, detail),
            ),
          ),
        ),
      );
    const s = selectors(data);
    let movements = [];
    if (page === 'yarnLeft')
      movements = data.knitting_bill_item
        .filter((k) => k.yarn_bill_item_id === row.id)
        .map((k) => ({
          label: s.knit(k).bill.invoice_number,
          party: s.knit(k).supplier,
          quantity: k.consumption,
        }));
    if (page === 'greige') {
      const lineIds = data.knitting_bill_item
        .filter((k) => k.knitting_bill_id + '|' + s.knit(k).name === row.id)
        .map((k) => k.id);
      movements = data.dyed_fabric_item
        .filter((d) => lineIds.includes(d.knitting_bill_item_id))
        .map((d) => ({
          label: s.dyed(d).bill.invoice_number,
          party: s.dyed(d).supplier,
          quantity: d.gross_quantity,
        }));
    }
    return (
      movements.length > 0 &&
      h(
        'details',
        { className: 'overview-line-details' },
        h('summary', null, 'See consumption by bill'),
        movements.map((m, i) =>
          h(
            'div',
            { key: i },
            h('span', null, `${m.label} · ${m.party}`),
            h('strong', null, `${fmt(m.quantity)} kg`),
          ),
        ),
      )
    );
  }
  function reconcile(id) {
    if (data.raw_material_check_in.some((r) => r.id === id && r.is_transferable)) {
      setNotice('Transferable receipts cannot be reconciled through Stock Out.');
      return;
    }
    if (can('create', 'materialIssues'))
      setEditor({ page: 'materialIssues', id: null, receiptId: id, reconciliation: true });
  }
  function labEdit(id, mode) {
    if (live && !liveReady) return;
    if (!can(mode === 'edition' ? 'create' : 'edit', 'labDips')) return;
    setEditor({ page: 'labDips', id: mode === 'edition' ? null : id, sourceId: id, mode });
  }
  function overviewLink(value, target, finishedGoods) {
    return target && value && value !== '—' && value !== 'Not selected' && can('view', target)
      ? h(
          'a',
          {
            href:
              '/fabric.html' +
              (live ? '?live=1' : '') +
              (finishedGoods ? '&finishedGoods=' + finishedGoods : '') +
              '#' +
              target,
            onClick: (event) => followWorkspaceLink(event, () => navigate(target, finishedGoods)),
          },
          value,
        )
      : value;
  }
  function lineDetails(rows, quantity) {
    return h(
      'details',
      {
        className: 'overview-line-details',
        onClick: (event) => event.stopPropagation(),
      },
      h('summary', null, 'See line items (' + rows.length + ')'),
      rows.map((row) =>
        h(
          'div',
          { key: row.id },
          h('span', null, row.name + (row.color ? ' · ' + row.color : '')),
          h('strong', null, fmt(row.quantity) + ' kg'),
        ),
      ),
      h(
        'div',
        { className: 'line-total' },
        h('span', null, 'Total'),
        h('strong', null, fmt(quantity) + ' kg'),
      ),
    );
  }
  function overview() {
    if (overviewColumns) {
      const links = recordOverviewLinks[page];
      const sources = new Map(
        links && page !== 'suppliers' ? data[spec.entity].map((record) => [record.id, record]) : [],
      );
      if (page === 'suppliers') {
        for (const table of ['yarn_supplier', 'knitter', 'dyer'])
          for (const record of data[table]) sources.set(table + ':' + record.id, record);
      }
      const labOverview = page === 'labDips';
      const mappings = labOverview
        ? new Map(data.color_map_by_brand.map((mapping) => [mapping.id, mapping]))
        : null;
      const colours = labOverview
        ? new Map(data.color_map.map((colour) => [colour.id, colour]))
        : null;
      const table = h(OverviewTable, {
        key: actor + ':' + page,
        defaultVisibility: labOverview
          ? labOverviewVisibility
          : (miscellaneousColumns?.visibility ?? inventoryColumns?.visibility),
        client: live ? getAccessClient() : null,
        grid: page === 'productionStatuses' ? 'overview-production-statuses' : 'overview-' + page,
        title: spec.title,
        manualFiltering: !!fabricReferencePage,
        manualSorting: !!fabricReferencePage,
        onQuery: fabricReferencePage ? referenceQueryHandler : undefined,
        onSearch: setupPage
          ? (value) => {
              if (value !== (referenceQuery.current.p_search || ''))
                void loadReferencePage({ p_search: value, p_offset: 0 });
            }
          : undefined,
        records: groups.map((group) => {
          if (page === 'materialOrders') return inventoryDocument(group);
          if (documentOverviewColumns) return fabricDocumentSummary(group, overviewColumns);
          const {
            id,
            rows: [record],
          } = group;
          if (labOverview) {
            const edition = sources.get(id);
            const mapping = mappings.get(edition.color_map_by_brand_id);
            const latest = versionsFor(data, id).at(-1);
            return {
              ...record,
              id,
              pantone: colours.get(mapping?.color_map_id)?.pantone_code || '—',
              statusOrder: statusFor(data, latest)?.sort_order,
              brandId: mapping?.brand_list_id,
            };
          }
          if (page === 'materialSuppliers') return { ...record, id, contact: record.name };
          if (page === 'materialStock')
            return { ...record, id, status: record.left > 0 ? 'Available' : 'Closed' };
          return page === 'productionWorkers'
            ? { ...record, id, contact: record.name }
            : { ...record, id };
        }),
        getSearchText:
          page === 'productionStatuses'
            ? undefined
            : ({ statusOrder: _statusOrder, brandId: _brandId, ...record }) =>
                (record.rows ?? [record]).flatMap((row) => Object.values(row)).join(' '),
        columns:
          page === 'materialContacts'
            ? contactOverviewColumns()
            : overviewColumns
                .filter((key) => key !== 'reconcile' || can('create', 'materialIssues'))
                .map((key) => ({
                  accessorKey: key,
                  header:
                    page === 'productionWorkers' && key === 'contact'
                      ? 'Company / contact'
                      : (inventoryColumns?.labels?.[key] ??
                        spec.columns.find((column) => column.key === key)?.label ??
                        fabricOverviewLabels[key]),
                  cell: ({ getValue, row }) => {
                    const value = getValue();
                    if (inventoryColumns) {
                      const record = row.original;
                      if (key === 'lineCount') {
                        return h(
                          'details',
                          {
                            className: 'overview-line-details',
                            onClick: (event) => event.stopPropagation(),
                          },
                          h('summary', null, 'See line items (' + value + ')'),
                          record.rows.map((line) =>
                            h(
                              'div',
                              { key: line.id },
                              overviewLink(line.name, 'materials'),
                              h(
                                'strong',
                                null,
                                [fmt(line.quantity), line.unit].filter(Boolean).join(' '),
                              ),
                            ),
                          ),
                        );
                      }
                      if (key === 'reconcile') {
                        return record.left > 0 && can('create', 'materialIssues')
                          ? h(
                              'button',
                              { type: 'button', onClick: () => reconcile(record.id) },
                              'Reconcile & close →',
                            )
                          : '—';
                      }
                      if (['status', 'reconciliation', 'direction'].includes(key)) {
                        const tone = ['Available', 'Received', 'Marked reconciled'].includes(value)
                          ? ' accepted'
                          : '';
                        return h('span', { className: 'lab-status' + tone }, value);
                      }
                      return overviewLink(
                        fmt(value) ?? '—',
                        inventoryOverviewTarget(page, key, record),
                      );
                    }
                    if (
                      page === 'contactCategories' &&
                      key === 'uses' &&
                      can('view', 'materialContacts')
                    ) {
                      const path = recordPath(page, 'contactPurpose', row.original.id);
                      return h(
                        'button',
                        {
                          type: 'button',
                          'aria-haspopup': 'dialog',
                          'aria-label': value + ' linked role records for ' + row.original.name,
                          onClick: (event) => followRecord(event, path),
                        },
                        value,
                      );
                    }
                    if (miscellaneousColumns && key === 'is_company')
                      return h(
                        'span',
                        { className: value === 'Yes' ? 'lab-status accepted' : 'lab-status' },
                        value,
                      );
                    if (key === 'lineCount')
                      return lineDetails(row.original.rows, row.original.quantity);
                    const target = fabricOverviewTargets[page]?.[key];
                    if (target && documentOverviewColumns) {
                      const values = [
                        ...new Set(row.original.rows.map((line) => line[key] || '—')),
                      ];
                      return values.map((label, index) =>
                        h(
                          React.Fragment,
                          { key: label },
                          index > 0 && ', ',
                          overviewLink(label, target),
                        ),
                      );
                    }
                    if (target) return overviewLink(value, target);
                    if (
                      (page === 'batches' && key === 'batch') ||
                      ((page === 'greige' || page === 'yarnLeft') && key === 'left')
                    ) {
                      return h(
                        React.Fragment,
                        null,
                        fmt(value) ?? '—',
                        reportDetails(row.original),
                      );
                    }
                    if (labOverview && key === 'status') {
                      const order = row.original.statusOrder;
                      const tone = order >= 4 ? ' accepted' : order === 3 ? ' failed' : '';
                      return h('span', { className: 'lab-status' + tone }, value);
                    }
                    if (labOverview && key === 'version') return value || '—';
                    if (labOverview && key === 'brand' && row.original.brandId != null)
                      return overviewLink(value, 'brands');
                    const relation = links?.[key];
                    if (relation && sources.get(row.original.id)?.[relation[0]] != null)
                      return overviewLink(value, relation[1]);
                    return page === 'productionStatuses'
                      ? h('span', { className: 'erp-overview-status' }, value ?? '—')
                      : documentOverviewColumns || spec.readonly
                        ? (fmt(value) ?? '—')
                        : (value ?? '—');
                  },
                })),
        canOpen:
          page === 'materialIssues'
            ? (record) => record.reconciliation !== 'Marked reconciled'
            : undefined,
        onOpen: labOverview
          ? setLabProgressId
          : !spec.readonly && can(page === 'materialContacts' ? 'view' : 'edit')
            ? edit
            : undefined,
      });
      const openEdition = labOverview && sources.get(labProgressId);
      return h(
        React.Fragment,
        null,
        table,
        openEdition &&
          h(LabProgress, {
            key: openEdition.id,
            data,
            lab: openEdition,
            onClose: () => setLabProgressId(null),
            selected: labSelections[openEdition.id],
            setSelected: (version) =>
              setLabSelections((selections) => ({ ...selections, [openEdition.id]: version })),
            onEdit: labEdit,
            editable: can('edit'),
            creatable: can('create'),
          }),
      );
    }

    if (spec.production)
      return h(ProductionOverview, {
        groups,
        spec,
        page,
        onEdit: edit,
        editable: can('edit'),
        stageDefinitions: data.stage,
      });
    if (spec.miscellaneous)
      return h(
        'section',
        { className: 'overview-grid' },
        groups.map((group, index) =>
          h(InventoryCard, {
            key: group.id,
            group,
            spec,
            page,
            index,
            onEdit: edit,
            editable: !spec.readonly && can('edit'),
          }),
        ),
      );
    return null;
  }
  function fabricHome() {
    return h(
      React.Fragment,
      null,
      h(
        'section',
        { className: 'fabric-hero' },
        h(
          'div',
          null,
          h('p', { className: 'eyebrow' }, 'FABRIC, FROM START TO FINISH'),
          h('h1', null, 'Know what came in.\nSee where it went.'),
          h('p', null, 'Keep yarn, knitting and dyeing connected—one clear record at a time.'),
          can('view', 'knitting') &&
            h(
              'button',
              { className: 'primary', onClick: () => navigate('knitting') },
              'Open knitting bills →',
            ),
        ),
        h(
          'div',
          { className: 'hero-route' },
          ['Yarn', 'Knitting', 'Dyeing', 'Ready'].map((name, i) =>
            h(
              'div',
              { key: name },
              h('span', null, ['◉', '▤', '◒', '✓'][i]),
              h('strong', null, name),
              h(
                'small',
                null,
                ['Receive & track', 'Create greige', 'Plan by colour', 'Trace every batch'][i],
              ),
            ),
          ),
        ),
      ),
      h(
        'section',
        { className: 'metric-grid' },
        [
          ['Yarn available', totals.yarnLeft, 'kg', 'yarnLeft'],
          ['Greige available', totals.greigeLeft, 'kg', 'greige'],
          ['Dyed fabric received', totals.dyed, 'kg', 'dyed'],
          ['Traceable batches', totals.batches, 'batches', 'batches'],
        ]
          .filter(([, , , target]) => can('view', target))
          .map(([label, value, unit, target], i) =>
            h(
              'button',
              { className: `metric-card tone-${i}`, key: target, onClick: () => navigate(target) },
              h('span', null, label),
              h('strong', null, fmt(value), h('small', null, unit)),
              h('span', { className: 'metric-link' }, 'View details →'),
            ),
          ),
      ),
      h(
        'div',
        { className: 'section-heading' },
        h('h2', null, 'Your Fabric workspace'),
        h('p', null, 'Overview for a quick read. Sheet for the details.'),
      ),
      h(
        'section',
        { className: 'workspace-links' },
        Object.entries(pages)
          .filter(([key, p]) => !p.section && can('view', key))
          .map(([key, p], i) =>
            h(
              'button',
              { key, className: 'workspace-link', onClick: () => navigate(key) },
              h('span', { className: 'workspace-number' }, String(i + 1).padStart(2, '0')),
              h('div', null, h('strong', null, p.title), h('small', null, p.subtitle)),
              h('span', null, '↗'),
            ),
          ),
      ),
    );
  }
  const activeLiveError =
    page === 'materialContacts'
      ? contactsError
      : page === 'contactCategories'
        ? contactPurposeError
        : page === 'bankAccountTypes'
          ? accountTypesError
          : liveInventoryPage(page)
            ? inventoryError
            : liveProductionPage(page)
              ? productionError
              : liveError;
  function renderFloor() {
    if (live && (!liveReady || productionError))
      return h(
        'section',
        null,
        h(
          'p',
          { role: productionError ? 'alert' : 'status' },
          productionError || 'Loading Production…',
        ),
        productionError && h('button', { onClick: refreshLive }, 'Retry'),
      );
    return can('view', 'productionUpdateTaskStatus')
      ? h(PortalTaskBoard, {
          preferenceClient: live ? getAccessClient() : null,
          data,
          actor,
          key: task,
          mode: 'floor',
          live: !!live,
          liveTasks: live
            ? productionTasks(data).filter(
                (row) => !data._page || data._page.partIds.includes(row.id),
              )
            : undefined,
          onCommit: live ? commitProduction : undefined,
          onImage: live ? production.image : undefined,
          onLoadPart: live
            ? (id) =>
                production.part(data, id, (snapshot) =>
                  applyProduction({ ...snapshot, _record: true }, ''),
                )
            : undefined,
          canEdit: can('edit', 'productionUpdateTaskStatus'),
          onSave: (next) => {
            if (can('edit', 'productionUpdateTaskStatus')) save({ ...state, data: next });
          },
        })
      : h('section', { className: 'access-denied' }, h('h1', null, 'Access restricted'));
  }
  const documentPage = Object.hasOwn(productionDocumentRoutes, page);
  const administrationPage = live && Object.hasOwn(adminTabs, page);
  const filesPage = page === 'files' || page === 'files-admin';
  function renderWorkspace() {
    if (pendingProduction.length)
      return h(
        'section',
        { 'aria-label': 'Submitted Production transactions' },
        h('h2', null, 'Check submitted Production transaction'),
        h(
          'p',
          null,
          'A previous response was lost. Check its committed receipt or retry the exact submitted request before starting another transaction.',
        ),
        pendingProduction.map((request) =>
          h(
            'div',
            { key: request.id, className: 'fabric-line' },
            h('p', null, `${request.command} · Request ${request.id}`),
            h(
              'p',
              null,
              `Production ${request.args.p_id || request.args.p_payload?.production_id || 'start'} · ${request.args.p_payload?.action || request.command}`,
            ),
            request.args.p_assignees &&
              h(
                'p',
                null,
                'Assigned employees: ' +
                  request.args.p_assignees
                    .map((id) => data.employee.find((row) => row.id === id)?.name || id)
                    .join(', '),
              ),
            request.args.p_flags &&
              h(
                'p',
                null,
                'Flags: ' +
                  request.args.p_flags
                    .map((id) => data.flags_list.find((row) => row.id === id)?.name || id)
                    .join(', '),
              ),
            request.args.p_payload?.pieces &&
              h(
                'p',
                null,
                'Submitted quantities: ' +
                  request.args.p_payload.pieces
                    .map(
                      (cell) =>
                        `${data.size_list.find((row) => row.id === data.item_size_list.find((size) => size.id === cell.item_size_list_id)?.size_list_id)?.size || cell.item_size_list_id}: ${cell.pieces_stock_out}`,
                    )
                    .join(' · '),
              ),
            h(
              'button',
              { disabled: recoveryBusy, onClick: () => recoverProduction(request) },
              'Check transaction status',
            ),
            h(
              'button',
              { disabled: recoveryBusy, onClick: () => recoverProduction(request, true) },
              'Retry submitted request',
            ),
          ),
        ),
        recoveryNotice && h('p', { role: 'status' }, recoveryNotice),
      );
    if (itemQr)
      return h(ItemQRLanding, {
        itemId: itemQr,
        actor,
        data,
        can,
        ready: liveReady,
        error: productionError || liveError,
        onRetry: refreshLive,
        onCommit: commitProduction,
        production,
      });
    if (page === 'fabricPlanner') {
      return plannerView
        ? h(plannerProgram ? ProgramFabricPlanner : FabricPlanner, {
            key: plannerProgram || 'all',
            onSourceChange: refreshLive,
            client: getAccessClient(),
            program: plannerProgram,
            canEdit: can('edit', 'productionItems'),
            canLink: can('edit', plannerProgram ? 'programs' : 'productionItems'),
            capabilities: {
              format: can('format', 'productionItems'),
              export: can('export', 'productionItems'),
              print: can('print', 'productionItems'),
            },
          })
        : h(
            'section',
            { className: 'access-denied' },
            h('h1', null, 'Fabric Planner access restricted'),
          );
    }
    if (administrationPage)
      return h(AccessApp, {
        key: actor,
        workspaceAccess: live,
        page,
        navigate,
        refreshWorkspaceAccess,
      });
    if (filesPage)
      return h(FilesWorkspace, {
        key: page,
        access: live,
        admin: page === 'files-admin',
        navigate,
      });
    if (page === 'firstcryPOValidator')
      return can('view', page)
        ? h(FirstcryPOValidator, {
            key: actor + ':' + can('export', page),
            canExport: can('export', page),
            authorize: async (action) => {
              if (!live) return can(action, 'firstcryPOValidator');
              const client = getAccessClient();
              const security = await client.rpc('erp_account_security');
              if (security.error || !security.data?.enabled || !security.data.ready) return false;
              const snapshot = await client.rpc('erp_access_snapshot');
              if (snapshot.error || !snapshot.data?.enabled) return false;
              return allowed(
                sessionAccessModel(snapshot.data),
                snapshot.data.actor,
                'firstcryPOValidator',
                action,
              );
            },
          })
        : h(
            'section',
            { className: 'access-denied' },
            h('h1', null, 'Firstcry PO Validator access restricted'),
          );
    if (!floor && !documentPage) {
      return h(
        React.Fragment,
        null,
        live
          ? h(WorkspaceConnectionBanner, { ready: liveReady })
          : h(
              'div',
              { className: 'access-preview' },
              h(
                'div',
                null,
                h('strong', null, 'ACCESS PREVIEW'),
                h('span', null, ' · test role behaviour; this is not a login'),
              ),
              h(
                'label',
                null,
                'Preview as',
                h(
                  'select',
                  {
                    'aria-label': 'Preview access as',
                    value: actor,
                    onChange: (e) => {
                      setActor(e.target.value);
                      setEditor(null);
                      setSelected(null);
                    },
                  },
                  access.users.map((u) =>
                    h(
                      'option',
                      { value: u.id, key: u.id },
                      `${u.name} · ${access.roles.find((r) => r.id === u.roleId)?.name}${u.active ? '' : ' · disabled'}`,
                    ),
                  ),
                ),
              ),
            ),
        Object.hasOwn(adminPages, page)
          ? h(AdminPanel, { page, access, actor, onSave: saveAccess })
          : Object.hasOwn(hrPages, page)
            ? h(HRPanel, {
                key: page,
                page,
                access,
                actor,
                live,
                contactChoices: data.contacts || [],
                contactItems: data.contact_items || [],
                onContacts: can('view', 'materialContacts')
                  ? () => navigate('materialContacts')
                  : undefined,
              })
            : page === 'finishedProducts' || Object.hasOwn(billingPages, page)
              ? page !== 'finishedProducts'
                ? live && can('view', page)
                  ? h(billingPages[page], {
                      client: getAccessClient(),
                      key: actor + ':' + page,
                      canCreate: can('create', page),
                      canEdit: can('edit', page),
                      canDelete: can('delete', page),
                      canViewPacking: can('view', 'billingPacking'),
                      canViewCartons: can('view', 'billingCartons'),
                      canCreatePacking: can('create', 'billingPacking'),
                      openInvoices: can('view', 'billingInvoices')
                        ? () => navigate('billingInvoices')
                        : undefined,
                      canViewReturns: can('view', 'billingReturns'),
                      canCreateReturn:
                        can('view', 'billingReturns') && can('create', 'billingReturns'),
                      poToOpen: billingPO,
                      onPOOpened: () => setBillingPO(null),
                      openPO: can('view', 'billingBuyerPO')
                        ? (id) => {
                            setBillingPO(id);
                            navigate('billingBuyerPO');
                          }
                        : undefined,
                      transportToOpen: billingTransport,
                      onTransportOpened: () => setBillingTransport(null),
                      openTransport: can('view', 'billingDispatch')
                        ? (id) => {
                            setBillingTransport(id);
                            navigate('billingDispatch');
                          }
                        : undefined,
                      invoiceToOpen: billingInvoice,
                      formalPO: billingFormalPO,
                      onFormalPOOpened: () => setBillingFormalPO(null),
                      createInvoice: can('create', 'billingInvoices')
                        ? (id) => {
                            setBillingFormalPO(id ?? '');
                            navigate('billingInvoices');
                          }
                        : undefined,
                      onInvoiceOpened: () => setBillingInvoice(null),
                      openInvoice: can('view', 'billingInvoices')
                        ? (id) => {
                            setBillingInvoice(id);
                            navigate('billingInvoices');
                          }
                        : undefined,
                      capabilities: {
                        format: can('format', page),
                        export: can('export', page),
                        print: can('print', page),
                      },
                    })
                  : h(
                      'section',
                      { className: 'access-denied' },
                      h('h1', null, pages[page].title + ' access restricted'),
                    )
                : can('view', 'finishedProducts')
                  ? !live && Object.hasOwn(finishedGoodsPreviewPages, finishedGoodsPage)
                    ? h('iframe', {
                        title: finishedGoodsPages[finishedGoodsPage],
                        src:
                          './finished-goods-preview.html?page=' +
                          finishedGoodsPreviewPages[finishedGoodsPage],
                        sandbox: 'allow-scripts',
                        style: { width: '100%', minHeight: '80vh', border: 0 },
                      })
                    : h(FinishedGoods, {
                        client: live ? getAccessClient() : null,
                        key: actor + ':' + finishedGoodsPage,
                        screen: finishedGoodsPage,
                        link: overviewLink,
                        canCreate: live && can('create'),
                        capabilities: {
                          format: can('format', 'finishedProducts'),
                          export: can('export', 'finishedProducts'),
                          print: can('print', 'finishedProducts'),
                        },
                      })
                  : h(
                      'section',
                      { className: 'access-denied' },
                      h('h1', null, 'Finished Goods access restricted'),
                    )
              : live && (!liveReady || activeLiveError)
                ? h(
                    'section',
                    null,
                    h(
                      'h2',
                      null,
                      activeLiveError ? 'Unable to load live records' : 'Loading database records…',
                    ),
                    activeLiveError && h('p', { role: 'alert' }, activeLiveError),
                    activeLiveError && h('button', { onClick: refreshLive }, 'Retry'),
                  )
                : live && page !== 'home' && page !== 'fabricOverview' && !connectedPage(page)
                  ? h(
                      'section',
                      null,
                      h('h2', null, 'This section is not connected yet'),
                      h('p', null, 'This module is awaiting its live backend connection.'),
                    )
                  : page === 'home'
                    ? h(OverviewPanel, {
                        data,
                        canView: (key) => can('view', key),
                        onNavigate: navigate,
                        live: !!live,
                      })
                    : page === 'fabricOverview'
                      ? fabricHome()
                      : !can('view')
                        ? h(
                            'section',
                            { className: 'access-denied' },
                            h('h1', null, 'Access restricted'),
                            h(
                              'p',
                              null,
                              'This page is not available to the selected preview role.',
                            ),
                          )
                        : page === 'transferableMaterials'
                          ? h(TransferableMaterials, {
                              data,
                              actor,
                              can,
                              client: live ? getAccessClient() : null,
                              onRefresh: live ? refreshLive : undefined,
                              onMovement: live
                                ? async (payload) => {
                                    await inventory.recordMovement(payload);
                                    const stock = await inventory.load();
                                    setState((previous) => ({
                                      ...previous,
                                      data: { ...previous.data, ...stock },
                                    }));
                                  }
                                : undefined,
                            })
                          : page === 'productionJobs'
                            ? h(JobHistory, {
                                data,
                                onUpdate: () => navigate('productionUpdateTaskStatus'),
                                canUpdate: can('edit', 'productionJobs'),
                              })
                            : ['productionTaskBoard', 'productionUpdateTaskStatus'].includes(page)
                              ? h(PortalTaskBoard, {
                                  preferenceClient: live ? getAccessClient() : null,
                                  key: page,
                                  data,
                                  live: !!live,
                                  liveTasks: live
                                    ? productionTasks(data).filter(
                                        (row) => !data._page || data._page.partIds.includes(row.id),
                                      )
                                    : undefined,
                                  remote:
                                    remoteProduction && data._page
                                      ? {
                                          ...data._page,
                                          busy: productionPaging,
                                          onPage: (offset) =>
                                            loadProductionPage({
                                              ...productionQuery.current,
                                              p_offset: offset,
                                            }),
                                          onQuery: ({ search, filters, sorting }) => {
                                            const next = {
                                              p_search: search,
                                              p_filters: filters,
                                              p_sort: sorting,
                                              p_offset: 0,
                                            };
                                            const signature = (query) =>
                                              JSON.stringify([
                                                query.p_search || '',
                                                query.p_filters || [],
                                                query.p_sort || [],
                                              ]);
                                            if (
                                              signature(next) !== signature(productionQuery.current)
                                            )
                                              void loadProductionPage(next);
                                          },
                                        }
                                      : undefined,
                                  onCommit: live ? commitProduction : undefined,
                                  onImage: live ? production.image : undefined,
                                  onLoadPart: live
                                    ? (id) =>
                                        production.part(data, id, (snapshot) =>
                                          applyProduction({ ...snapshot, _record: true }, ''),
                                        )
                                    : undefined,
                                  onOpenItem: can('view', 'productionItems')
                                    ? openBoardItem
                                    : undefined,
                                  onSearchParts: live ? production.searchStarts : undefined,
                                  onStart: live
                                    ? async (part, employee, lock) =>
                                        applyProduction(
                                          await production.start(data, part, employee, lock),
                                        )
                                    : undefined,
                                  actor,
                                  mode: page === 'productionTaskBoard' ? 'board' : 'update',
                                  onOpenFloor: (url) =>
                                    navigate('productionUpdateTaskStatus', undefined, url),
                                  canEdit: can('edit'),
                                  canCreate: can('create', 'productionJobs'),
                                  onCreate: (next) => {
                                    if (live || !can('create', 'productionJobs')) return;
                                    save({ ...state, data: next });
                                  },
                                  onSave: (next) => {
                                    if (live || !can('edit')) return;
                                    save({ ...state, data: next });
                                  },
                                })
                              : h(
                                  React.Fragment,
                                  null,
                                  h(RecordPageHeading, {
                                    eyebrow:
                                      (spec.section === 'billing'
                                        ? 'BILLING / '
                                        : spec.section === 'colours'
                                          ? 'COLOURS / '
                                          : spec.section === 'production'
                                            ? 'PRODUCTION / '
                                            : spec.section === 'inventory'
                                              ? 'RAW MATERIAL INVENTORY / '
                                              : spec.section === 'miscellaneous'
                                                ? 'MISCELLANEOUS / '
                                                : 'FABRIC / ') + spec.title.toUpperCase(),
                                    title: spec.title,
                                    description: spec.subtitle,
                                    view,
                                    action:
                                      overviewColumns && !spec.readonly && can('create')
                                        ? h(
                                            'button',
                                            { className: 'primary', onClick: () => edit(null) },
                                            spec.newLabel ||
                                              (page === 'suppliers'
                                                ? '+ Add supplier'
                                                : '+ New document'),
                                          )
                                        : overviewColumns
                                          ? null
                                          : undefined,
                                    onView: (mode) => {
                                      setView(mode);
                                      setLabProgressId(null);
                                      setLabSelections({});
                                      setSelected(null);
                                    },
                                  }),
                                  !overviewColumns &&
                                    h(
                                      RecordPageActions,
                                      {
                                        view,
                                        label: 'Search ' + spec.title,
                                        placeholder: searchPlaceholder,
                                        value: query,
                                        onSearch: (value) => {
                                          setQuery(value);
                                          setSelected(null);
                                        },
                                      },
                                      !spec.readonly &&
                                        can('create') &&
                                        h(
                                          'button',
                                          { className: 'primary', onClick: () => edit(null) },
                                          spec.newLabel ||
                                            (page === 'suppliers'
                                              ? '+ Add supplier'
                                              : '+ New document'),
                                        ),
                                      !spec.readonly &&
                                        can(page === 'materialContacts' ? 'view' : 'edit') &&
                                        view === 'sheet' &&
                                        h(
                                          'button',
                                          {
                                            disabled:
                                              query !== sheetQuery ||
                                              !selected?.documentId ||
                                              !records.includes(selected),
                                            onClick: () => edit(selected.documentId),
                                          },
                                          page === 'materialContacts'
                                            ? can('edit')
                                              ? 'View/Edit'
                                              : 'View'
                                            : spec.master
                                              ? 'Edit selected record'
                                              : 'Edit selected document',
                                        ),
                                    ),
                                  page === 'materialStock' &&
                                    view === 'sheet' &&
                                    can('create', 'materialIssues') &&
                                    h(
                                      'button',
                                      {
                                        className: 'primary',
                                        disabled: !selected || selected.left <= 0,
                                        onClick: () => reconcile(selected.id),
                                      },
                                      'Reconcile selected stock',
                                    ),
                                  referencePage &&
                                    referenceMetadata &&
                                    h(
                                      'div',
                                      {
                                        className: 'fabric-actions',
                                        'aria-label': 'Record pages',
                                      },
                                      h(
                                        'span',
                                        { role: 'status' },
                                        `${referenceMetadata.total} matching records. ${setupPage ? 'Sort and column filters apply to this page.' : 'Grouping applies to this page.'}`,
                                      ),
                                      h(
                                        'button',
                                        {
                                          disabled: referenceBusy || referenceMetadata.offset === 0,
                                          onClick: () =>
                                            loadReferencePage({
                                              ...referenceQuery.current,
                                              p_offset: Math.max(0, referenceMetadata.offset - 50),
                                            }),
                                        },
                                        'Previous',
                                      ),
                                      h(
                                        'button',
                                        {
                                          disabled: referenceBusy || !referenceMetadata.hasNext,
                                          onClick: () =>
                                            loadReferencePage({
                                              ...referenceQuery.current,
                                              p_offset: referenceMetadata.offset + 50,
                                            }),
                                        },
                                        'Next',
                                      ),
                                    ),
                                  h(RecordPageStatus, {
                                    notice,
                                    onRefresh: live ? refreshLive : undefined,
                                  }),
                                  view === 'overview' &&
                                    !overviewColumns &&
                                    records.length === 0 &&
                                    h(RecordPageEmpty, {
                                      query,
                                      prompt: spec.master
                                        ? 'Add the first record to get started.'
                                        : 'Add the first document to get started.',
                                    }),
                                  view === 'overview'
                                    ? overview()
                                    : h(FabricSheet, {
                                        key: actor + ':' + page,
                                        page,
                                        spec,
                                        records,
                                        paged: !!referencePage,
                                        client: live ? getAccessClient() : null,
                                        preferences,
                                        onSelect: setSelected,
                                        onNotice: setNotice,
                                        capabilities: {
                                          format: can('format'),
                                          export: can('export'),
                                          print: can('print'),
                                        },
                                      }),
                                ),
      );
    }
    if (floor) return renderFloor();
    return can('view')
      ? null
      : h('section', { className: 'access-denied' }, h('h1', null, 'Access restricted'));
  }
  const shell = {
    'data-production-documents': documentPage ? '' : undefined,
    className: `${itemQr ? 'item-qr-shell' : 'fabric-shell'}${administrationPage || filesPage ? ' access-workspace' : ''}${sidebarOpen ? '' : ' sidebar-collapsed'}`,
  };
  const main = {
    className: filesPage
      ? 'access-live-shell files-live'
      : administrationPage
        ? 'access-live-shell'
        : 'fabric-main',
  };
  const sidebar = h(WorkspaceSidebar, {
    live,
    access,
    actor,
    page: floor ? 'productionUpdateTaskStatus' : page,
    finishedGoodsPage,
    open: sidebarOpen,
    onClose: () => setSidebarOpen(false),
    onPage: navigate,
    onWorkspaceLink: live ? navigate : undefined,
    onProductionDocument: navigate,
    onFinishedGoods: (key) => navigate('finishedProducts', key),
  });
  const toolbar = h(WorkspaceMenuToolbar, {
    open: sidebarOpen,
    onToggle: () => setSidebarOpen((open) => !open),
  });
  return h(
    React.Fragment,
    null,
    h(
      'div',
      shell,
      !itemQr && sidebar,
      h(
        'main',
        main,
        !itemQr && toolbar,
        documentPage && live && h(WorkspaceConnectionBanner, { ready: liveReady }),
        h(ProductionDocumentWorkspace, {
          key: live?.actor,
          page: documentPage ? page : null,
          can,
          changes: productionDocumentChanges,
          navigate,
        }),
        renderWorkspace(),
      ),
    ),
    page === 'contactCategories' &&
      contactPurpose &&
      h(ContactPurposeContacts, {
        key: actor + ':' + contactPurpose,
        purpose: contactPurpose,
        name: data.contact_purpose.find(({ id }) => id === contactPurpose)?.type,
        client: live ? getAccessClient() : null,
        commands: contacts,
        data,
        can,
        onOpen: (id) => {
          const url = new URL(location.href);
          url.searchParams.set('contactRecord', id);
          history.pushState(null, '', url);
          syncRoute();
        },
        onClose: () => {
          const url = new URL(location.href);
          url.searchParams.delete('contactPurpose');
          url.searchParams.delete('contactRecord');
          history.pushState(null, '', url);
          syncRoute();
        },
      }),
    editor &&
      h(
        editor.page === 'programs'
          ? ProgramEditor
          : editor.page === 'labDips'
            ? LabEditor
            : editor.page === 'materialContacts'
              ? ContactEditor
              : editor.page === 'productionItems'
                ? live
                  ? ProductionItemEditor
                  : ItemEditor
                : editor.page === 'productionJobs'
                  ? JobEditor
                  : BillEditor,
        {
          key: `${editor.page}:${editor.id || 'new'}`,
          page: editor.page,
          id: editor.sourceId || editor.id,
          mode: editor.mode,
          readOnly:
            !!editor.readOnly ||
            (editor.page === 'productionItems' && !can('edit', 'productionItems')),
          returnLabel: editor.fromBoard ? 'Back to Task Board' : 'Close',
          data: editor.data || data,
          receiptId: editor.receiptId,
          reconciliation: editor.reconciliation,
          canEditFiles: can('edit', editor.page),
          onFilesSaved: refreshLive,
          onOpenPlanner:
            plannerView && editor.page === 'programs' && editor.id
              ? () => openProgramPlanner(editor.id)
              : undefined,
          onSave: live && editor.page === 'materialContacts' ? saveLiveContact : saveData,
          onReload: live && editor.page === 'materialContacts' ? reloadContacts : undefined,
          onRefreshAccountTypes:
            live && editor.page === 'materialContacts' && can('view', 'contactBankAccounts')
              ? reloadAccountTypes
              : undefined,
          verifiers: live
            ? (data.dyed_bill_verifiers || []).filter((v) => v[editor.id ? 'edit' : 'create'])
            : access.users
                .filter(
                  (u) =>
                    u.active !== false &&
                    allowed(access, u.id, 'dyeBills', editor.id ? 'edit' : 'create'),
                )
                .map((u) => ({ id: u.id, label: `${u.name} · ${u.employeeCode || 'Preview'}` })),
          can,
          onClose: closeEditor,
        },
      ),
  );
}
createRoot(document.getElementById('fabric-root')).render(
  location.pathname === productionDocumentPath ||
    workspacePathPage(location) ||
    new URLSearchParams(location.search).has('qrItem') ||
    new URLSearchParams(location.search).get('live') === '1' ||
    (import.meta.env.PROD && import.meta.env.VITE_DATA_MODE === 'supabase')
    ? h(WorkspaceGate, {
        render: (live, refreshWorkspaceAccess) =>
          new URLSearchParams(location.search).has('qrItem')
            ? h(ItemQRRouteGate, null, h(App, { live, refreshWorkspaceAccess }))
            : h(App, { live, refreshWorkspaceAccess }),
      })
    : h(App),
);
