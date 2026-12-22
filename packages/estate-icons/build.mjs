// The icons' SVG files, generated from the @heroicons/react components.
//
//   node packages/estate-icons/build.mjs <path to a node_modules holding react, react-dom and @heroicons/react 2.2>
//
// Writes estate/icons/<name>.svg for every row below. excel.svg is drawn by hand and is not generated.
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const nm = process.argv[2]
if (!nm) { console.error('usage: node build.mjs <node_modules path>'); process.exit(2) }
const require = createRequire(join(nm, 'x.js'))
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const outline = require('@heroicons/react/24/outline')
const solid = require('@heroicons/react/24/solid')

// name -> [glyph, 'solid'?] — one row per file.
const ICONS = {
  'add': ['PlusIcon'], 'add-person': ['UserPlusIcon'], 'edit': ['PencilSquareIcon'], 'save': ['CheckIcon'],
  'approve': ['CheckBadgeIcon'], 'delete': ['TrashIcon'], 'remove-person': ['UserMinusIcon'], 'block': ['NoSymbolIcon'],
  'close': ['XMarkIcon'], 'refresh': ['ArrowPathIcon'], 'replace': ['ArrowsRightLeftIcon'],
  'return': ['ArrowUturnLeftIcon'], 'restore': ['ArrowUturnUpIcon'], 'leave': ['ArrowLeftStartOnRectangleIcon'],
  'audience': ['UserGroupIcon'], 'impersonate': ['UserIcon'], 'enter': ['ArrowRightEndOnRectangleIcon'],
  'favourite': ['StarIcon'], 'favourite-on': ['StarIcon', 'solid'], 'balance': ['BanknotesIcon'], 'book': ['DocumentCheckIcon'],
  'copy': ['ClipboardDocumentIcon'], 'copied': ['CheckIcon'], 'code': ['CodeBracketIcon'], 'download': ['ArrowDownTrayIcon'], 'upload': ['ArrowUpTrayIcon'],
  'attach': ['PaperClipIcon'], 'store': ['ArrowDownOnSquareIcon'], 'print': ['PrinterIcon'], 'email': ['EnvelopeIcon'],
  'call': ['PhoneIcon'], 'call-school': ['PhoneArrowUpRightIcon'], 'text': ['ChatBubbleLeftIcon'], 'search': ['MagnifyingGlassIcon'],
  'link': ['LinkIcon'], 'external': ['ArrowTopRightOnSquareIcon'], 'feed': ['RssIcon'], 'meet-none': ['VideoCameraSlashIcon'],
  'contact': ['IdentificationIcon'], 'mail-thread': ['EnvelopeOpenIcon'], 'place': ['MapPinIcon'], 'folder': ['FolderIcon'],
  'previous': ['ChevronLeftIcon'], 'next': ['ChevronRightIcon'], 'up': ['ChevronUpIcon'], 'back': ['ArrowLeftIcon'],
  'expand': ['ChevronRightIcon'], 'collapse': ['ChevronDownIcon'], 'expand-all': ['ChevronDoubleDownIcon'],
  'collapse-all': ['ChevronDoubleUpIcon'], 'menu': ['Bars3Icon'], 'home': ['HomeIcon'], 'help': ['QuestionMarkCircleIcon'],
  'info': ['InformationCircleIcon'], 'sign-in': ['ArrowRightEndOnRectangleIcon'], 'sign-out': ['ArrowRightStartOnRectangleIcon'], 'sessions': ['FingerPrintIcon'],
  'sort': ['ChevronUpDownIcon'], 'sort-up': ['ChevronUpIcon'], 'sort-down': ['ChevronDownIcon'],
  'doc': ['DocumentTextIcon'], 'sheet': ['TableCellsIcon'], 'slides': ['PresentationChartBarIcon'], 'form': ['ClipboardDocumentListIcon'],
  'image': ['PhotoIcon'], 'video': ['FilmIcon'], 'audio': ['MusicalNoteIcon'], 'youtube': ['PlayCircleIcon'], 'archive': ['ArchiveBoxIcon'],
  'file': ['DocumentIcon'],
  'done': ['CheckCircleIcon', 'solid'], 'failed': ['XCircleIcon', 'solid'], 'waiting': ['ClockIcon', 'solid'],
  'open': ['EllipsisHorizontalCircleIcon'], 'warning': ['ExclamationTriangleIcon', 'solid'],
  'locked': ['LockClosedIcon'], 'unlocked': ['LockOpenIcon'], 'refused': ['ShieldExclamationIcon'], 'owner': ['ShieldCheckIcon'],
  'people': ['UsersIcon'], 'weather': ['SunIcon'],
  'clear': ['BackspaceIcon'], 'end': ['StopCircleIcon'], 'autofill': ['SparklesIcon'], 'take-photo': ['CameraIcon'],
  'to': ['ArrowRightIcon'], 'person': ['UserCircleIcon'], 'child': ['FaceSmileIcon'], 'go': ['ArrowLongRightIcon'],
  'duplicate': ['DocumentDuplicateIcon'], 'allocate': ['TagIcon'], 'ledger': ['BookOpenIcon'],
  'amount': ['CurrencyDollarIcon'], 'statement': ['ReceiptPercentIcon'], 'explanation': ['ChatBubbleBottomCenterTextIcon'],
  'money-in': ['ArrowDownCircleIcon'], 'money-out': ['ArrowUpCircleIcon'], 'charge': ['BuildingLibraryIcon'],
  'trade': ['ArrowsUpDownIcon'], 'income': ['ArrowTrendingUpIcon'],
}

const here = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'estate', 'icons')
let n = 0
for (const [name, [glyph, style]] of Object.entries(ICONS)) {
  const C = (style === 'solid' ? solid : outline)[glyph]
  if (!C) { console.error(`no ${style ?? 'outline'} ${glyph} in this @heroicons/react`); process.exit(1) }
  const svg = renderToStaticMarkup(React.createElement(C, { 'aria-hidden': undefined }))
    .replace(' aria-hidden="true"', '').replace(' data-slot="icon"', '')
    .replace('<svg ', '<svg width="24" height="24" ')
  writeFileSync(join(here, `${name}.svg`), `<!-- estate icon: ${name} — Heroicons 2.2 ${style ?? 'outline'} ${glyph} (MIT) -->\n${svg}\n`)
  n++
}
console.log(`${n} estate icons written to ${here}`)
