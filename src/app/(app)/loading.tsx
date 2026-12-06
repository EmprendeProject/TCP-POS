import styles from "./loading.module.css";

export default function Loading() {
  return (
    <div className={styles.wrap} aria-busy="true" aria-label="Cargando">
      <div className={styles.bar} />
      <div className={styles.grid}>
        <div className={styles.block} />
        <div className={styles.block} />
        <div className={styles.block} />
        <div className={styles.wide} />
      </div>
    </div>
  );
}
