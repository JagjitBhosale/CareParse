import {
  LayoutDashboard,
  Users,
  Files,
  Waypoints,
  ClipboardCheck,
  MessagesSquare,
  Activity,
  ScrollText,
  Settings,
} from 'lucide-react'
export const navigation = [
  ['/', 'Overview', LayoutDashboard],
  ['/patients', 'Patients', Users],
  ['/documents', 'Documents', Files],
  ['/referrals', 'Referrals', Waypoints],
  ['/review', 'Clinical Review', ClipboardCheck],
  ['/assistant', 'AI Assistant', MessagesSquare],
  ['/jobs', 'Processing Jobs', Activity],
  ['/audit', 'Audit Logs', ScrollText],
  ['/settings', 'Settings', Settings],
] as const
