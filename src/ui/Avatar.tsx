import { DEVELOPER_INK, developerColour, initials } from '../theme';
import './ui.css';

export function Avatar({ subject }: { subject: string }) {
  return (
    <span
      className="ui-avatar"
      title={subject}
      style={{ background: developerColour(subject), color: DEVELOPER_INK }}
    >
      {initials(subject)}
    </span>
  );
}
