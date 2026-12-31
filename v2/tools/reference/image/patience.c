/*
 * PHP's uniqid() reads the clock until the microsecond changes. When the clock is
 * frozen that never happens and the request hangs. So: after 100 identical answers
 * in a row, gettimeofday() moves on by one microsecond, and by one more after every
 * further 100. The second stays the same for the first hundred million calls of a
 * process. A clock that runs, or was just set, is passed on as it is.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <sys/time.h>

int gettimeofday(struct timeval *restrict tv, void *restrict tz)
{
	static int (*next)(struct timeval *restrict, void *restrict);
	static __thread struct timeval last;
	static __thread unsigned long same;
	int result;

	if (!next)
		*(void **) &next = dlsym(RTLD_NEXT, "gettimeofday");
	result = next(tv, tz);
	if (result != 0)
		return result;
	if (tv->tv_sec != last.tv_sec || tv->tv_usec != last.tv_usec) {
		last = *tv;
		same = 0;
		return 0;
	}
	same++;
	tv->tv_usec += (same / 100) % 1000000;
	tv->tv_sec += (same / 100) / 1000000 + tv->tv_usec / 1000000;
	tv->tv_usec %= 1000000;
	return 0;
}
