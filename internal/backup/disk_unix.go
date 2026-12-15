//go:build !windows

package backup

import "syscall"

func fsSpace(path string) (totalBytes, freeBytes int64) {
	target := resolveExistingDir(path)
	var st syscall.Statfs_t
	if err := syscall.Statfs(target, &st); err != nil {
		return 0, 0
	}
	return int64(st.Blocks) * int64(st.Bsize), int64(st.Bavail) * int64(st.Bsize)
}
