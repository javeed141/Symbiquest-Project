import crest from './assets/suchitra-crest.webp';

export function SchoolCrest({ className }) {
  return <img className={className} src={crest} alt="" width="192" height="192" />;
}

export default function SchoolBrand({ href = '/', section = 'Family resources', className = '' }) {
  return (
    <a className={`school-mark ${className}`} href={href}>
      <SchoolCrest className="school-crest" />
      <span>
        <span className="school-name">Suchitra Academy</span>
        <span className="school-section">{section}</span>
      </span>
    </a>
  );
}
