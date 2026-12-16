const copy = {
  pageTitle: ['Company setup', '회사 설치'],
  loading: ['Loading setup…', '불러오는 중…'],
  loadError: ['Could not load setup. Check that Paper Kit is running.', '설정을 불러오지 못했습니다. Paper Kit 실행 상태를 확인하세요.'],
  retry: ['Try again', '다시 시도'],
  install: ['Install', '설치'],
  confirm: ['Confirm settings', '설정 확정'],
  tooLarge: ['The settings exceed 32 KB. Shorten the entries and try again.', '설정이 32KB를 넘습니다. 입력 내용을 줄인 뒤 다시 시도하세요.'],
  saving: ['Sending…', '전송 중…'],
  company: ['Company', '회사'],
  accounts: ['Agent accounts', '에이전트 계정'],
  driveNote: ['The whole company is backed up to your Google Drive every day. You sign in to Google once during the installation.', '매일 회사 전체를 Google Drive에 백업합니다. 설치 중에 Google 로그인을 한 번 요청합니다.'],
  companyName: ['Company name', '회사 이름'],
  nameExample: ['e.g. Northfield Studio', '예: 노스필드 스튜디오'],
  purpose: ['What work do you want this company to do?', '이 회사에서 어떤 일을 하고 싶나요?'],
  purposeExample: ['For example, I want to build a 2D game in our own engine and release a playable build every Friday.', '예: 자체 엔진으로 2D 게임을 만들고, 매주 금요일에 플레이 가능한 빌드를 배포하고 싶어요.'],
  agentAccounts: ['Account or agent tool', '계정 또는 에이전트 도구'],
  accountExample: ['e.g. ', '예: '],
  addAccount: ['Add another account', '계정 추가'],
  removeAccount: ['Remove account', '계정 삭제'],
  selectAccount: ['Enter at least one account.', '사용할 계정을 하나 이상 입력하세요.'],
  duplicateAccount: ['This account is already listed.', '이미 입력한 계정입니다.'],
  additionalRequests: ['Additional requests', '추가 요청'],
  driveFolder: ['Google Drive folder', 'Google Drive 폴더'],
  checkField: ['Check this value and try again.', '이 항목을 확인해 주세요.'],
  saveError: ['Could not save. Check Paper Kit and try again.', '저장하지 못했습니다. Paper Kit 실행 상태를 확인한 뒤 다시 시도하세요.'],
  installerUnavailable: ['Could not reach the installation agent. Ask it to start the local installer, then try again.', '설치 에이전트에 연결하지 못했습니다. 에이전트에게 로컬 설치를 시작해 달라고 한 뒤 다시 시도하세요.'],
  conflict: ['Setup was already confirmed. Reload to see the saved settings.', '이미 확정된 설정이 있습니다. 새로 고침해 확인하세요.'],
  waiting: ['◷ Waiting for the installer', '◷ 설치 대기 중'],
  installing: ['◷ Installing', '◷ 설치 중'],
  interrupted: ['Installation was interrupted. Ask the installation agent to resume.', '설치가 중단됐습니다. 설치 에이전트에게 이어서 진행해 달라고 요청하세요.'],
  failed: ['Installation failed. Ask the installation agent to check what happened.', '설치에 실패했습니다. 설치 에이전트에게 원인을 확인해 달라고 요청하세요.'],
  noResult: ['The installer did not report a result. Ask the installation agent to check the installation.', '설치 결과를 받지 못했습니다. 설치 에이전트에게 설치 상태를 확인해 달라고 요청하세요.'],
  notStarted: ['Ask the installation agent to start the installer.', '설치 에이전트에게 설치를 시작해 달라고 요청하세요.'],
  waitingHelp: ['Your settings are saved.', '설치 설정을 저장했습니다.'],
  ready: ['✓ Company ready', '✓ 회사 준비 완료'],
  attention: ['! Setup needs attention', '! 설치 확인 필요'],
  attentionHelp: ['Check the installer for the next step.', '설치 도구에서 다음 단계를 확인하세요.'],
  refresh: ['Check status', '상태 확인'],
  refreshError: ['Could not check the current status. Try again.', '현재 상태를 확인하지 못했습니다. 다시 시도하세요.'],
  openCompany: ['Open company', '회사 열기'],
  openCao: ['Open CAO', 'CAO 열기'],
  installDetails: ['Installation details', '설치 세부 정보'],
  asmWorkspace: ['ASM workspace', 'ASM 워크스페이스'],
  presets: ['Presets', '프리셋'],
  nextRun: ['Next backup', '다음 백업'],
  verifiedAt: ['Backup verified', '백업 확인 일시'],
  progress: ['Settings sections', '설치 설정 항목'],
  language: ['Language', '언어'],
};

const $ = selector => document.querySelector(selector);
const portableData = $('#portable-setup');
const portable = portableData ? JSON.parse(portableData.textContent) : null;
const requestedLanguage = new URLSearchParams(location.search).get('lang');
let language = portable?.language || (['en', 'ko'].includes(requestedLanguage) ? requestedLanguage : navigator.language.startsWith('ko') ? 'ko' : 'en');
const t = key => copy[key][language === 'ko' ? 1 : 0];
const sections = {company: 'company', accounts: 'accounts-section'};
const statusKeys = {ready: 'ready', 'needs-attention': 'attention'};
const runnerMessageKeys = {
  'runner-interrupted': 'interrupted', 'runner-failed': 'failed',
  'runner-no-result': 'noResult', 'runner-not-started': 'notStarted',
};
const serverFields = {
  companyName: 'companyName', purpose: 'purpose', accounts: 'account-0', comments: 'comments',
};
const state = {loaded: false, saving: false, accounts: [], config: null, result: null, loadError: false, refreshError: false, retryError: false, formError: null};
const draft = {companyName: '', purpose: '', accounts: [''], comments: ''};

function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content != null) node.textContent = content;
  return node;
}

function dataRow(key, value) {
  const row = el('div', 'data-row');
  row.append(el('dt', '', t(key)), el('dd', '', value));
  return row;
}

function withLabel(key, control) {
  const wrapper = el('div', 'field');
  const label = el('label', '', t(key));
  label.htmlFor = control.id;
  wrapper.append(label, control);
  return wrapper;
}

function field(key, name, {multiline = false, required = false, placeholder = '', maxLength, hint} = {}) {
  const control = el(multiline ? 'textarea' : 'input');
  control.id = control.name = name;
  control.value = draft[name];
  control.placeholder = placeholder;
  control.required = required;
  control.maxLength = maxLength;
  const wrapper = withLabel(key, control);
  if (hint) {
    const description = el('p', 'note', t(hint));
    description.id = name + '-hint';
    control.setAttribute('aria-describedby', description.id);
    wrapper.insertBefore(description, control);
  }
  return wrapper;
}

function iconButton(key, symbol) {
  const button = el('button', 'icon-button', symbol);
  button.type = 'button';
  button.title = t(key);
  button.setAttribute('aria-label', t(key));
  return button;
}

function accountMatch(name) {
  const key = name.normalize('NFC').toLowerCase();
  return state.accounts.find(account => Object.values(account.label).some(label => label.normalize('NFC').toLowerCase() === key));
}

function accountInputs(focusIndex) {
  const list = $('#account-list');
  list.replaceChildren(...draft.accounts.map((value, index) => {
    const row = el('div', 'account-entry');
    const input = el('input');
    input.id = 'account-' + index;
    input.name = 'account';
    input.value = value;
    input.maxLength = 120;
    if (state.accounts.length) input.placeholder = t('accountExample') + state.accounts[0].label[language];
    input.autocomplete = 'off';
    input.setAttribute('list', 'account-examples');
    input.setAttribute('aria-label', t('agentAccounts') + (index ? ' ' + (index + 1) : ''));
    input.addEventListener('input', () => { draft.accounts[index] = input.value; });
    row.append(input);
    if (draft.accounts.length > 1) {
      const remove = iconButton('removeAccount', '×');
      remove.setAttribute('aria-label', t('removeAccount') + ' ' + (value || index + 1));
      remove.addEventListener('click', () => {
        draft.accounts.splice(index, 1);
        accountInputs(Math.min(index, draft.accounts.length - 1));
      });
      row.append(remove);
    }
    return row;
  }));
  if (focusIndex !== undefined) document.getElementById('account-' + focusIndex).focus();
}

function accountFields() {
  const group = el('div', 'field');
  const header = el('div', 'account-label');
  const label = el('label', '', t('agentAccounts'));
  label.htmlFor = 'account-0';
  const add = iconButton('addAccount', '+');
  add.id = 'add-account';
  add.addEventListener('click', () => {
    draft.accounts.push('');
    accountInputs(draft.accounts.length - 1);
  });
  header.append(label, add);
  const list = el('div', 'account-list');
  list.id = 'account-list';
  const examples = el('datalist');
  examples.id = 'account-examples';
  for (const account of state.accounts) {
    const option = el('option');
    option.value = account.label[language];
    examples.append(option);
  }
  group.append(header, list, examples);
  return [group];
}

function renderForm() {
  const fields = {
    company: [field('companyName', 'companyName', {required: true, maxLength: 120, placeholder: t('nameExample')}),
      field('purpose', 'purpose', {required: true, multiline: true, maxLength: 2000, hint: 'purposeExample'})],
    accounts: [...accountFields(), el('p', 'note', t('driveNote'))],
  };
  const panels = Object.entries(sections).map(([key, id]) => {
    const section = el('section', 'setup-section');
    section.id = id;
    const heading = el('h2', 'section-heading', t(key));
    heading.id = id + '-title';
    section.setAttribute('aria-labelledby', heading.id);
    section.append(heading, ...fields[key]);
    return section;
  });
  const requests = el('div', 'setup-section');
  requests.append(field('additionalRequests', 'comments', {multiline: true, maxLength: 2000}));
  $('#stage').replaceChildren(...panels, requests);
  accountInputs();
  $('#forward').textContent = t(state.saving ? 'saving' : portable ? 'install' : 'confirm');
  $('#forward').disabled = state.saving;
}

function updateLocation() {
  const links = [...$('#steps').querySelectorAll('a')];
  if (!links.length || !$('#company')) return;
  const threshold = parseFloat(getComputedStyle($('#company')).scrollMarginTop) || 12;
  let current = links[0];
  for (const link of links) {
    const section = document.getElementById(link.hash.slice(1));
    if (section.getBoundingClientRect().top <= threshold + 2) current = link;
  }
  if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) current = links.at(-1);
  for (const link of links) {
    if (link === current) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

function renderNavigation() {
  const list = $('#steps');
  const nav = list.closest('nav');
  nav.hidden = Boolean(state.config) || !state.loaded;
  nav.setAttribute('aria-label', t('progress'));
  list.replaceChildren(...Object.entries(sections).map(([key, id]) => {
    const item = el('li');
    const anchor = el('a', '', t(key));
    anchor.href = '#' + id;
    item.append(anchor);
    return item;
  }));
  updateLocation();
}

function safeLink(value, labelKey) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value, portable ? portable.endpoint : location.origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const link = el('a', '', t(labelKey));
    link.href = url.href;
    return link;
  } catch {
    return null;
  }
}

function timestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'shortOffset',
  }).format(date);
}

function renderResult(focus = false) {
  const panel = $('#result');
  const result = state.result || {};
  const running = portable && result.status === 'waiting' && result.message === 'runner-running';
  const retry = portable && result.status === 'needs-attention' && result.message === 'runner-not-started';
  const statusLabel = running ? 'installing' : statusKeys[result.status] || 'waiting';
  const heading = el('h2', '', t(statusLabel));
  heading.tabIndex = -1;
  heading.setAttribute('role', 'status');
  const runnerMessage = portable && runnerMessageKeys[result.message];
  const internalMessage = running || result.message === 'invalid-operator-result';
  const message = runnerMessage ? t(runnerMessage) : internalMessage ? '' : result.message;
  const help = statusLabel === 'waiting' ? t('waitingHelp') : statusLabel === 'attention' ? t('attentionHelp') : '';
  panel.dataset.status = result.status || 'waiting';
  panel.replaceChildren(heading);
  if (message || help) panel.append(el('p', 'note', message || help));
  const links = [safeLink(result.companyUrl, 'openCompany'), safeLink(result.caoUrl, 'openCao')].filter(Boolean);
  if (links.length) {
    const group = el('div', 'result-links');
    group.append(...links);
    panel.append(group);
  }
  const rows = [];
  if (result.asmWorkspace) rows.push(dataRow('asmWorkspace', result.asmWorkspace));
  if (Array.isArray(result.presets) && result.presets.length) rows.push(dataRow('presets', result.presets.join('\n')));
  if (result.backup?.folder) rows.push(dataRow('driveFolder', result.backup.folder));
  if (result.backup?.nextRunAt) rows.push(dataRow('nextRun', timestamp(result.backup.nextRunAt)));
  if (result.backup?.verifiedAt) rows.push(dataRow('verifiedAt', timestamp(result.backup.verifiedAt)));
  if (rows.length) {
    const details = el('details');
    const values = el('dl');
    values.append(...rows);
    details.append(el('summary', '', t('installDetails')), values);
    panel.append(details);
  }
  if (state.refreshError) {
    const error = el('p', 'feedback error', t('refreshError'));
    error.setAttribute('role', 'status');
    panel.append(error);
  }
  if (state.retryError) {
    const error = el('p', 'feedback error', t('installerUnavailable'));
    error.setAttribute('role', 'alert');
    panel.append(error);
  }
  const actions = el('div', 'result-links');
  if (retry) {
    const install = el('button', 'primary', t(state.saving ? 'saving' : 'install'));
    install.type = 'button';
    install.disabled = state.saving;
    install.addEventListener('click', retryInstall);
    actions.append(install);
  }
  const check = el('button', 'secondary', t('refresh'));
  check.type = 'button';
  check.disabled = state.saving;
  check.addEventListener('click', () => refreshResult(true));
  actions.append(check);
  panel.append(actions);
  if (focus) heading.focus();
}


function showFormError(key) {
  state.formError = key;
  const message = $('#form-error');
  message.hidden = !key;
  message.textContent = key ? t(key) : '';
}

function render(focus = false) {
  document.documentElement.lang = language;
  document.title = t('pageTitle') + ' | Paper Kit';
  document.querySelectorAll('[data-text]').forEach(node => { node.textContent = t(node.dataset.text); });
  document.querySelectorAll('[data-language]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.language === language));
  });
  $('.language').setAttribute('aria-label', t('language'));
  $('#load-message').hidden = state.loaded;
  $('#load-message').textContent = t(state.loadError ? 'loadError' : 'loading');
  $('#retry').hidden = !state.loadError;
  $('#setup-form').hidden = !state.loaded || Boolean(state.config);
  $('#result').hidden = !state.config;
  if (state.config) renderResult(focus);
  else if (state.loaded) renderForm();
  renderNavigation();
  showFormError(state.formError);
}

async function api(method = 'GET', body) {
  const headers = {};
  if (portable) headers['X-Paper-Kit-Install'] = portable.token;
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(portable ? portable.endpoint : '/api/setup', {
    method,
    cache: 'no-store',
    headers,
    body: body ? JSON.stringify(body) : undefined,
    ...(portable ? {redirect: 'error', signal: AbortSignal.timeout(5000)} : {}),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error('Setup request failed'), { status: response.status, field: data.field });
  return data;
}

let poll;
let refreshing = false;

function queueRefresh() {
  clearTimeout(poll);
  if (state.config && !state.saving && state.result?.status !== 'ready') poll = setTimeout(() => refreshResult(false), 3000);
}

async function load() {
  state.loadError = false;
  render();
  try {
    const { accounts, config, result } = await api();
    Object.assign(state, { accounts, config, result, loaded: true });
  } catch {
    state.loadError = true;
  }
  render();
  queueRefresh();
}

async function refreshResult(manual) {
  if (refreshing || state.saving) return;
  clearTimeout(poll);
  refreshing = true;
  const snapshot = state.result;
  const previous = JSON.stringify(snapshot);
  const hadError = state.refreshError;
  try {
    const { result } = await api();
    if (!state.saving && snapshot === state.result) {
      state.result = result;
      state.refreshError = false;
      if (result?.message !== 'runner-not-started') state.retryError = false;
    }
  } catch {
    if (!state.saving && snapshot === state.result && (manual || portable)) state.refreshError = true;
  } finally {
    refreshing = false;
    if (!state.saving && (manual || hadError !== state.refreshError || previous !== JSON.stringify(state.result))) {
      renderResult(manual);
    }
    queueRefresh();
  }
}


async function retryInstall() {
  if (!portable || state.saving || state.result?.status !== 'needs-attention' ||
    state.result.message !== 'runner-not-started') return;
  clearTimeout(poll);
  state.saving = true;
  state.retryError = false;
  renderResult();
  try {
    Object.assign(state, await api('POST', state.config), {refreshError: false});
  } catch {
    state.retryError = true;
  } finally {
    state.saving = false;
    renderResult(true);
    queueRefresh();
  }
}

function fieldError(id, key) {
  const control = document.getElementById(id);
  control.setCustomValidity(t(key));
  control.focus();
  control.reportValidity();
}

function submittedConfig() {
  const accounts = [];
  const seen = new Set();
  for (const [index, input] of draft.accounts.entries()) {
    const value = input.trim();
    if (!value) continue;
    const guide = accountMatch(value);
    const key = guide?.id || value.normalize('NFC').toLowerCase();
    if (seen.has(key)) {
      fieldError('account-' + index, 'duplicateAccount');
      return null;
    }
    seen.add(key);
    accounts.push(guide?.id || {name: value});
  }
  if (!accounts.length) {
    fieldError('account-0', 'selectAccount');
    return null;
  }
  return {companyName: draft.companyName.trim(), purpose: draft.purpose.trim(), accounts, comments: draft.comments.trim()};
}

$('#setup-form').addEventListener('input', event => {
  const control = event.target;
  if (!control.name) return;
  showFormError(null);
  control.setCustomValidity('');
  if (control.name === 'account') {
    for (const row of document.querySelectorAll('[name="account"]')) row.setCustomValidity('');
  } else {
    draft[control.name] = control.value;
  }
});

$('#setup-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (state.saving) return;
  const config = submittedConfig();
  if (!config) return;
  state.saving = true;
  const button = $('#forward');
  $('#stage').inert = true;
  button.disabled = true;
  button.textContent = t('saving');
  showFormError(null);
  try {
    const saved = await api('POST', config);
    Object.assign(state, saved);
    render(true);
  } catch (error) {
    if (error.status === 409) {
      try {
        const saved = await api();
        if (saved.config) {
          Object.assign(state, saved);
          render(true);
        } else {
          showFormError('conflict');
        }
      } catch {
        showFormError('conflict');
      }
    } else if (error.status === 400 && Object.hasOwn(serverFields, error.field)) {
      $('#stage').inert = false;
      fieldError(serverFields[error.field], 'checkField');
    } else {
      showFormError(error.status === 413 ? 'tooLarge' : portable ? 'installerUnavailable' : 'saveError');
    }
  } finally {
    state.saving = false;
    $('#stage').inert = false;
    button.disabled = false;
    button.textContent = t(portable ? 'install' : 'confirm');
    queueRefresh();
  }
});

window.addEventListener('scroll', updateLocation, {passive: true});
$('#retry').addEventListener('click', load);
document.querySelectorAll('[data-language]').forEach(button => {
  button.addEventListener('click', () => {
    if (button.dataset.language === language) return;
    language = button.dataset.language;
    if (!portable) {
      const url = new URL(location.href);
      url.searchParams.set('lang', language);
      history.replaceState(null, '', url);
    }
    render();
  });
});
if (portable) {
  Object.assign(state, {accounts: portable.accounts, loaded: true});
  render();
  api().then(saved => {
    if (!saved.config || state.saving || state.config) return;
    Object.assign(state, saved);
    render();
    queueRefresh();
  }).catch(() => {});
} else {
  load();
}
