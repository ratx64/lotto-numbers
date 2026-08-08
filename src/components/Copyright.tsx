export const Copyright = () => {
  const currYear = new Date().getFullYear();

  return (
    <footer className="copyright">
      <a className="copyright__link" href="mailto:contact@yourmom.com">
        contact@yourmom.com
      </a>
      <p className="copyright__text">
        © {currYear} Your Mom. Not affiliated with EuroJackpot operators.
      </p>
    </footer>
  );
};
