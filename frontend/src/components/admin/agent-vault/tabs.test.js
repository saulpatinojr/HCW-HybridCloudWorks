import * as tabs from './tabs';
import { describeTabResolver } from '../tabContract';

describeTabResolver(tabs, {
  route: '/admin/agent-vault',
  redirects: { notes: 'activity', write: 'direction', pause: 'controls' },
});
