#ifndef STRMIFY_RQBIT_H
#define STRMIFY_RQBIT_H
#ifdef __cplusplus
extern "C" {
#endif
// Caller owns the returned JSON string and must release it with strmify_rqbit_free.
char *strmify_rqbit_start(const char *download_dir);
void strmify_rqbit_stop(void);
void strmify_rqbit_free(char *value);
#ifdef __cplusplus
}
#endif
#endif
