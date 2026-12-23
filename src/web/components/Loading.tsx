/** A small book leafing through its own pages. */
export const Loading = ({ children }: { children: React.ReactNode }) => (
  <div className="loading" role="status">
    <span className="leafing" aria-hidden="true"><i /><i /><i /></span>
    <span>{children}</span>
  </div>
);
