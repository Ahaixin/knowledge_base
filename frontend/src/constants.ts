import type { DocType, Role, Visibility } from './api/client'

export const ROLE_LABELS: Record<Role, string> = {
  admin: '管理员',
  director: '主任',
  teacher: '教师',
  student: '学生',
}

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  outline: '大纲',
  lesson_plan: '教案',
  question_bank: '题库',
  other: '其他',
}

export const VISIBILITY_LABELS: Record<Visibility, string> = {
  public: '公开',
  role: '按角色',
  private: '仅本人',
}

export const STATUS_LABELS: Record<string, string> = {
  pending: '等待中',
  processing: '处理中',
  completed: '已完成',
  failed: '失败',
}

export const UPLOAD_TYPES_BY_ROLE: Record<Role, DocType[]> = {
  admin: ['outline', 'lesson_plan', 'question_bank', 'other'],
  director: ['outline', 'lesson_plan', 'question_bank', 'other'],
  teacher: ['lesson_plan', 'question_bank', 'other'],
  student: [],
}

export const NODE_NAME_TO_CN: Record<string, string> = {
  node_item_name_confirm: '商品名确认',
  node_multi_search: '并发检索调度',
  node_search_embedding: '向量检索',
  node_search_embedding_hyde: 'HyDE 假设文档检索',
  node_query_kg: '知识图谱查询',
  node_web_search_mcp: '联网检索',
  node_join: '检索结果汇聚',
  node_rrf: 'RRF 融合',
  node_rerank: '重排序',
  node_answer_output: '答案生成',
  upload_file: '文件上传',
  node_entry: '入口校验',
  node_pdf_to_md: 'PDF 解析',
  node_md_img: '图片处理',
  node_document_split: '文档切分',
  node_item_name_recognition: '商品名识别',
  node_bge_embedding: '向量生成',
  node_import_milvus: '向量入库',
  node_import_kg: '图谱入库',
}
