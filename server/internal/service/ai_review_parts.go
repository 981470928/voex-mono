package service

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"github.com/pmezard/go-difflib/difflib"
	"voex-server/internal/shared"
)

// An unchanged span has Text; a decision has ID and contributes Before or After.
// All spans preserve the original Markdown bytes, including trailing newlines.
type aiReviewPart struct {
	ID     string `json:"id,omitempty"`
	Kind   string `json:"kind,omitempty"`
	Text   string `json:"text,omitempty"`
	Before string `json:"before,omitempty"`
	After  string `json:"after,omitempty"`
	Line   int    `json:"line,omitempty"`
}

// Bound response size and matcher work for highly fragmented or generated Markdown.
const maxReviewSpans = 768

var reviewWords = regexp.MustCompile(`\p{Han}|[\p{Latin}\p{N}_]+|\s+|.`)

func reviewLines(s string) []string {
	if s == "" {
		return nil
	}
	lines := strings.SplitAfter(s, "\n")
	if lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	return lines
}

// Treat a fenced code block as a unit so accepting a change keeps its delimiters.
func reviewUnits(s string) []string {
	lines := reviewLines(s)
	units := make([]string, 0, min(len(lines), 4096))
	for i := 0; i < len(lines); i++ {
		start := i
		trimmed := strings.TrimSpace(lines[i])
		if strings.HasPrefix(trimmed, "```") || strings.HasPrefix(trimmed, "~~~") {
			char := trimmed[:1]
			n := len(trimmed) - len(strings.TrimLeft(trimmed, char))
			for i+1 < len(lines) {
				i++
				closing := strings.TrimSpace(lines[i])
				if len(closing) >= n && strings.Trim(closing, char) == "" {
					break
				}
			}
		} else if strings.HasPrefix(trimmed, "|") {
			for i+1 < len(lines) && strings.HasPrefix(strings.TrimSpace(lines[i+1]), "|") {
				i++
			}
		}
		units = append(units, strings.Join(lines[start:i+1], ""))
	}
	return units
}

func reviewTextParts(before, after string) []aiReviewPart {
	if before == after {
		return []aiReviewPart{{Text: before}}
	}
	a, b := reviewUnits(before), reviewUnits(after)
	parts := []aiReviewPart{}
	changed := func(old, new string) { parts = append(parts, aiReviewPart{Kind: "text", Before: old, After: new}) }
	equal := func(text string) {
		if text != "" {
			parts = append(parts, aiReviewPart{Text: text})
		}
	}
	// Trim unchanged edges before bounding work for very large documents.
	first := 0
	for first < len(a) && first < len(b) && a[first] == b[first] {
		first++
	}
	endA, endB := len(a), len(b)
	for endA > first && endB > first && a[endA-1] == b[endB-1] {
		endA--
		endB--
	}
	equal(strings.Join(a[:first], ""))
	left, right := a[first:endA], b[first:endB]
	switch {
	case max(len(left), len(right)) > 4096 || len(left)*len(right) > 2000000:
		changed(strings.Join(left, ""), strings.Join(right, ""))
	default:
		for _, op := range difflib.NewMatcher(left, right).GetOpCodes() {
			old, new := left[op.I1:op.I2], right[op.J1:op.J2]
			switch {
			case op.Tag == 'e':
				equal(strings.Join(old, ""))
			case len(old) == len(new):
				for i, line := range old {
					if len(parts) > maxReviewSpans {
						break
					}
					next := new[i]
					if len(line)+len(next) > 768 || strings.Contains(strings.TrimSuffix(line, "\n"), "\n") || strings.Contains(strings.TrimSuffix(next, "\n"), "\n") {
						changed(line, next)
						continue
					}
					x, y := reviewWords.FindAllString(line, -1), reviewWords.FindAllString(next, -1)
					for _, w := range difflib.NewMatcher(x, y).GetOpCodes() {
						lhs, rhs := strings.Join(x[w.I1:w.I2], ""), strings.Join(y[w.J1:w.J2], "")
						if w.Tag == 'e' {
							equal(lhs)
						} else {
							changed(lhs, rhs)
						}
					}
				}
			case len(old) == 0 || len(new) == 0:
				// Keep blank lines with adjacent content. Multiple new paragraphs
				// can be reviewed independently, including in a newly created file.
				units := new
				if len(old) > 0 {
					units = old
				}
				start := 0
				for i := range units {
					if i+1 < len(units) && strings.TrimSpace(units[i+1]) == "" {
						continue
					}
					value := strings.Join(units[start:i+1], "")
					if len(old) > 0 {
						changed(value, "")
					} else {
						changed("", value)
					}
					start = i + 1
				}
			default:
				changed(strings.Join(old, ""), strings.Join(new, ""))
			}
			if len(parts) > maxReviewSpans {
				break
			}
		}
	}
	if len(parts) > maxReviewSpans {
		parts = nil
		equal(strings.Join(a[:first], ""))
		changed(strings.Join(left, ""), strings.Join(right, ""))
	}
	equal(strings.Join(a[endA:], ""))
	return parts
}

func aiReviewPlan(changes []AIChange) [][]aiReviewPart {
	plan := make([][]aiReviewPart, len(changes))
	for f, c := range changes {
		before := c.BeforeContent
		if c.Kind == "create" {
			before = ""
		}
		parts := reviewTextParts(before, c.AfterContent)
		if c.Kind == "update" && c.BeforeName != c.AfterName {
			parts = append([]aiReviewPart{{Kind: "rename", Before: c.BeforeName, After: c.AfterName}}, parts...)
		}
		if c.Kind == "create" && c.AfterContent == "" {
			parts = []aiReviewPart{{Kind: "create", After: c.AfterName}}
		}
		line := 1
		for i := range parts {
			p := &parts[i]
			if p.Kind != "" {
				p.ID = fmt.Sprintf("v1-%d-%d", f, i)
				p.Line = line
			}
			if p.Kind == "" {
				line += strings.Count(p.Text, "\n")
			}
			if p.Kind == "text" {
				line += strings.Count(p.After, "\n")
			}
		}
		plan[f] = parts
	}
	return plan
}

func selectedAIChanges(changes []AIChange, accepted []string) []AIChange {
	if accepted == nil {
		return changes
	} // Existing clients applied the complete snapshot.
	selected := make(map[string]bool, len(accepted))
	for _, id := range accepted {
		if selected[id] {
			shared.Fail(http.StatusBadRequest, "审阅中包含重复的修改编号")
		}
		selected[id] = true
	}
	effective := make([]AIChange, 0, len(changes))
	for i, parts := range aiReviewPlan(changes) {
		change := changes[i]
		var content strings.Builder
		include := false
		for _, part := range parts {
			if part.ID == "" {
				content.WriteString(part.Text)
				continue
			}
			take := selected[part.ID]
			delete(selected, part.ID)
			include = include || take
			switch part.Kind {
			case "rename":
				if !take {
					change.AfterName = change.BeforeName
				}
			case "text":
				if take {
					content.WriteString(part.After)
				} else {
					content.WriteString(part.Before)
				}
			}
		}
		if include {
			change.AfterContent = content.String()
			effective = append(effective, change)
		}
	}
	if len(selected) > 0 {
		shared.Fail(http.StatusBadRequest, "修改编号已失效，请重新打开审阅")
	}
	return effective
}
